import test from 'node:test'
import assert from 'node:assert/strict'
import { FRESH_MS, withReadCache, warm, type Cached } from './readCache.ts'
import type { Backend } from '../backend.ts'

function fake() {
  const calls: Record<string, number> = {}
  const state = { dashboard: 'd1', vocab: 'v1', fail: false }
  const hit = (n: string) => (calls[n] = (calls[n] ?? 0) + 1)
  const b = {
    dashboard: async () => (hit('dashboard'), state.dashboard),
    vocab: async () => (hit('vocab'), state.fail ? Promise.reject(new Error('boom')) : state.vocab),
    board: async (by: string) => (hit('board:' + by), by),
    me: async () => (hit('me'), 'me'),
    reviewWord: async () => (hit('reviewWord'), 'ok'),
  } as unknown as Backend
  return { b, calls, state }
}
const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms))

test('asked again within the fresh time, a read makes no request', async () => {
  const { b, calls } = fake()
  let t = 1000
  const c = withReadCache(b, () => t)
  assert.equal(await c.dashboard(), 'd1')
  t += FRESH_MS - 1
  assert.equal(await c.dashboard(), 'd1')
  assert.equal(calls.dashboard, 1)
})

test('after that the old answer is there at once, and a new one is fetched', async () => {
  const { b, calls, state } = fake()
  let t = 0
  const c = withReadCache(b, () => t)
  await c.dashboard()
  state.dashboard = 'd2'
  t += FRESH_MS + 1
  const p = c.dashboard() as unknown as Cached<string>
  assert.equal(p.hasCached, true)
  assert.equal(p.cached, 'd1') // shown at once
  assert.equal(await p, 'd2') // then replaced
  assert.equal(calls.dashboard, 2)
})

test('the first ask has nothing kept; two asks at once make one request', async () => {
  const { b, calls } = fake()
  const c = withReadCache(b)
  const a = c.dashboard() as unknown as Cached<string>
  const d = c.dashboard() as unknown as Cached<string>
  assert.equal(a.hasCached, undefined)
  await Promise.all([a, d])
  assert.equal(calls.dashboard, 1)
})

test('the arguments are part of the key', async () => {
  const { b, calls } = fake()
  const c = withReadCache(b)
  await c.board('week')
  await c.board('total')
  await c.board('week')
  assert.deepEqual([calls['board:week'], calls['board:total']], [1, 1])
})

test('a failed request is not kept', async () => {
  const { b, calls, state } = fake()
  const c = withReadCache(b)
  state.fail = true
  await assert.rejects(() => c.vocab() as Promise<unknown>)
  state.fail = false
  assert.equal(await c.vocab() as unknown, 'v1')
  assert.equal(calls.vocab, 2)
})

test('a change makes the kept answers stale: the next read fetches again, and the ones looked at are fetched on their own', async () => {
  const { b, calls, state } = fake()
  const c = withReadCache(b)
  await c.dashboard()
  warm(() => void c.vocab()) // warmed, never looked at
  await wait()
  await c.reviewWord(1, 'good')
  state.dashboard = 'd2'
  assert.equal(await c.dashboard(), 'd2') // not the kept one: it was stale
  await wait(1700)
  assert.equal(calls.vocab, 1) // nobody looked at it: not fetched again by itself
  assert.equal(calls.dashboard, 2)
  state.dashboard = 'd3'
  await c.reviewWord(1, 'good')
  await wait(1700) // the dashboard has been looked at: it is brought up to date by itself
  assert.equal(calls.dashboard, 3)
})

test('neutral calls (a poll, a lookup) leave the kept answers alone', async () => {
  const { b, calls } = fake()
  const c = withReadCache(b)
  await c.dashboard()
  await c.me()
  await c.dashboard()
  assert.equal(calls.dashboard, 1)
  assert.equal(calls.me, 1)
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { markSeen, pickNudge, seenIds, variant, VARIANTS } from './nudgeLines.ts'
import type { VocabProgress } from '../types.ts'
import { en } from '../locales/en.ts'
import { vi } from '../locales/vi.ts'
import { MASCOTS } from '../profile/mascots.ts'

const progress = (over: Partial<VocabProgress> = {}): VocabProgress => ({ goal: 10, today: 0, done: false, streak: 0, longest: 0, at_risk: false, week: [], ...over })
const pick = (p: VocabProgress | null, over: { due?: number; hour?: number } = {}) => pickNudge({ progress: p, due: over.due ?? 0, hour: over.hour ?? 9, day: '2026-10-26' })

test('nothing to say before the progress is known, or when there is nothing to do', () => {
  assert.equal(pick(null), null)
  assert.equal(pick(progress({ goal: 0 })), null)
})

test('a new day starts with a greeting that follows the hour, or the words waiting when there are some', () => {
  assert.equal(pick(progress(), { hour: 9 })?.text, 'nudge.hello.morning')
  assert.equal(pick(progress(), { hour: 20 })?.text, 'nudge.hello.evening')
  assert.equal(pick(progress(), { hour: 2 })?.text, 'nudge.hello.night')
  const due = pick(progress(), { due: 6 })
  assert.equal(due?.text, 'nudge.due')
  assert.equal(due?.n, 6)
})

test('a streak in danger is said before the greeting, and is not a cheer', () => {
  const n = pick(progress({ streak: 4, at_risk: true }), { due: 3 })
  assert.equal(n?.text, 'nudge.streakRisk')
  assert.equal(n?.n, 4)
  assert.equal(n?.cheer, false)
})

test('a learner who lost their streak is welcomed back, not scolded', () => {
  assert.equal(pick(progress({ longest: 9 }))?.text, 'nudge.back')
})

test('close to the goal is encouraged, and each step has its own id so it is said once per step', () => {
  const two = pick(progress({ today: 8 }))
  const one = pick(progress({ today: 9 }))
  assert.equal(two?.text, 'nudge.almost')
  assert.equal(two?.n, 2)
  assert.equal(one?.n, 1)
  assert.notEqual(two?.id, one?.id)
  assert.equal(pick(progress({ today: 3 })), null) // part way: no interruption
})

test('reaching the goal is cheered, and a streak milestone is cheered louder, once for that length', () => {
  const goal = pick(progress({ today: 10, done: true, streak: 4 }))
  assert.equal(goal?.text, 'nudge.goalDone')
  assert.equal(goal?.cheer, true)
  const week = pick(progress({ today: 10, done: true, streak: 7 }))
  assert.equal(week?.text, 'nudge.milestone')
  assert.equal(week?.id, 'milestone-7')
  assert.equal(week?.n, 7)
})

test('what the buddy has said is remembered, newest kept, and a broken store is not fatal', () => {
  const store = new Map<string, string>()
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) } })
  assert.deepEqual(seenIds(), [])
  markSeen('a')
  markSeen('b')
  markSeen('a')
  assert.deepEqual(seenIds(), ['b', 'a'])
  for (let i = 0; i < 60; i++) markSeen(`x${i}`)
  assert.equal(seenIds().length, 40)
  store.set('talkwise.nudgeSeen', '{oops')
  assert.deepEqual(seenIds(), [])
})

test('every buddy has its own line for every kind of nudge, in both languages', () => {
  const kinds = ['milestone', 'goalDone', 'streakRisk', 'almost', 'back', 'due', 'hello.morning', 'hello.afternoon', 'hello.evening', 'hello.night']
  for (const m of MASCOTS) for (const k of kinds) for (let v = 1; v <= VARIANTS; v++) for (const dict of [en, vi] as Record<string, string>[]) assert.ok(dict[`nudge.${k}.${m}.${v}`], `nudge.${k}.${m}.${v}`)
})

test('the variant is stable for a line, always one of the available ones, and changes from day to day', () => {
  const ids = Array.from({ length: 30 }, (_, i) => `hello-2026-10-${i + 1}`)
  const seen = new Set(ids.map(variant))
  assert.equal(variant(ids[0]), variant(ids[0]))
  assert.ok([...seen].every((v) => v >= 1 && v <= VARIANTS))
  assert.equal(seen.size, VARIANTS) // over a month all of them come up
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bumpPace, readPace, reachedNow, setPaceGoal, DEFAULT_GOAL } from './packPace.ts'

const mem = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
}

test('a new learner has the default goal and nothing done', () => {
  assert.deepEqual(readPace(mem(), '2026-12-06'), { day: '2026-12-06', n: 0, goal: DEFAULT_GOAL })
})

test('words done count up for the day and start again the next day, the goal stays', () => {
  const s = mem()
  setPaceGoal(s, 5, '2026-12-06')
  for (let i = 0; i < 3; i++) bumpPace(s, '2026-12-06')
  assert.equal(readPace(s, '2026-12-06').n, 3)
  assert.deepEqual(readPace(s, '2026-12-07'), { day: '2026-12-07', n: 0, goal: 5 })
})

test('the goal is reached once, on the word that reaches it; no limit never stops', () => {
  const s = mem()
  setPaceGoal(s, 5, 'd')
  const hits = Array.from({ length: 7 }, () => reachedNow(bumpPace(s, 'd')))
  assert.deepEqual(hits, [false, false, false, false, true, false, false])
  setPaceGoal(s, 0, 'd')
  assert.equal(reachedNow(bumpPace(s, 'd')), false)
})

test('a broken or strange saved value falls back to the default', () => {
  const s = mem()
  s.setItem('talkwise.packPace', '{oops')
  assert.equal(readPace(s, 'd').goal, DEFAULT_GOAL)
  s.setItem('talkwise.packPace', JSON.stringify({ day: 'd', n: 2, goal: 7 }))
  assert.deepEqual(readPace(s, 'd'), { day: 'd', n: 2, goal: DEFAULT_GOAL })
})

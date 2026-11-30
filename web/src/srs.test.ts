import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GRADES, isLearned, nextLevel, outcome, waitMinutes, waitParts } from './srs.ts'

test('the six levels wait 2 hours, 1, 2, 3, 5 and 8 days', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((l) => waitMinutes(l)), [120, 1440, 2880, 4320, 7200, 11520])
  assert.equal(waitMinutes(9), 11520) // never beyond the last level
})

test('a word often forgotten waits less, down to 60%, from level 2 up', () => {
  assert.equal(waitMinutes(4, 2), 4320 * 0.8)
  assert.equal(waitMinutes(4, 9), 4320 * 0.6)
  assert.equal(waitMinutes(1, 9), 120)
})

test('the grades move a word as on the server', () => {
  assert.deepEqual(GRADES.map((g) => nextLevel(5, g)), [3, 5, 6, 6])
  assert.deepEqual(GRADES.map((g) => nextLevel(0, g)), [0, 1, 1, 2])
  assert.deepEqual(GRADES.map((g) => nextLevel(1, g)), [1, 1, 2, 3])
  assert.deepEqual(GRADES.map((g) => nextLevel(6, g)), [4, 6, 6, 6])
})

test('a preview says the new level and when it is due: forgotten words come back in ten minutes', () => {
  assert.deepEqual(outcome(5, 0, 'again'), { level: 3, minutes: 10 })
  assert.deepEqual(outcome(2, 0, 'good'), { level: 3, minutes: 2880 })
  assert.deepEqual(outcome(2, 1, 'good'), { level: 3, minutes: Math.round(2880 * 0.9) })
  assert.deepEqual(outcome(0, 0, 'good'), { level: 1, minutes: 120 })
  assert.deepEqual(outcome(3, 0, 'hard'), { level: 3, minutes: 2880 })
})

test('learned from the third level', () => {
  assert.deepEqual([0, 1, 2, 3, 6].map(isLearned), [false, false, false, true, true])
})

test('a wait is shown in minutes, hours or days', () => {
  assert.deepEqual(waitParts(10), { n: 10, unit: 'min' })
  assert.deepEqual(waitParts(120), { n: 2, unit: 'hour' })
  assert.deepEqual(waitParts(1440), { n: 1, unit: 'day' })
  assert.deepEqual(waitParts(11520), { n: 8, unit: 'day' })
})

/// <reference types="node" />
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { goalText, parseGoal, toggleGoal } from './goals.ts'

test('several reasons and one of their own make one line, in a fixed order', () => {
  assert.equal(goalText({ keys: ['travel', 'work'], other: '  talk to my  grandchildren ' }), 'Work and career; Travel; talk to my grandchildren')
  assert.equal(goalText({ keys: [], other: '' }), '')
  assert.equal(goalText({ keys: ['media'], other: 'a; b' }), 'Films, music and books; a, b') // the separator cannot hide in their own words
})

test('a saved line reads back, including the old single goal and a goal typed anywhere else', () => {
  assert.deepEqual(parseGoal('Work and career; Travel; talk to my grandchildren'), { keys: ['work', 'travel'], other: 'talk to my grandchildren' })
  assert.deepEqual(parseGoal('Study or exams'), { keys: ['study'], other: '' })
  assert.deepEqual(parseGoal('IELTS 7.0'), { keys: [], other: 'IELTS 7.0' })
  assert.deepEqual(parseGoal(''), { keys: [], other: '' })
  assert.deepEqual(parseGoal(goalText({ keys: ['daily', 'media'], other: 'my job' })), { keys: ['daily', 'media'], other: 'my job' })
})

test('their own words are kept short', () => {
  assert.equal(goalText({ keys: [], other: 'x'.repeat(100) }).length, 60)
})

test('toggling a reason', () => {
  assert.deepEqual(toggleGoal(['work'], 'travel'), ['work', 'travel'])
  assert.deepEqual(toggleGoal(['work', 'travel'], 'work'), ['travel'])
})

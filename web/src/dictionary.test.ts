import test from 'node:test'
import assert from 'node:assert/strict'
import { nextIndex, normalizeQuery, splitMatch } from './dictionary.ts'

test('normalizeQuery squeezes spaces and lower-cases', () => {
  assert.equal(normalizeQuery('  RU '), 'ru')
  assert.equal(normalizeQuery('Ice   Cr'), 'ice cr')
  assert.equal(normalizeQuery('   '), '')
})

test('splitMatch separates what was typed from the rest of the word', () => {
  assert.deepEqual(splitMatch('running', 'ru'), ['ru', 'nning'])
  assert.deepEqual(splitMatch('Running', ' RU '), ['Ru', 'nning']) // keeps the word's own spelling
  assert.deepEqual(splitMatch('run', 'run'), ['run', ''])
  assert.deepEqual(splitMatch('ice cream', 'ice c'), ['ice c', 'ream'])
})

test('splitMatch highlights nothing when the word does not start with the query', () => {
  assert.deepEqual(splitMatch('sprint', 'ru'), ['', 'sprint'])
  assert.deepEqual(splitMatch('run', ''), ['', 'run'])
  assert.deepEqual(splitMatch('run', 'runner'), ['', 'run'])
})

test('nextIndex wraps round the suggestions', () => {
  assert.equal(nextIndex(-1, 3, 'ArrowDown'), 0)
  assert.equal(nextIndex(0, 3, 'ArrowDown'), 1)
  assert.equal(nextIndex(2, 3, 'ArrowDown'), 0)
  assert.equal(nextIndex(-1, 3, 'ArrowUp'), 2)
  assert.equal(nextIndex(0, 3, 'ArrowUp'), 2)
  assert.equal(nextIndex(2, 3, 'ArrowUp'), 1)
  assert.equal(nextIndex(0, 0, 'ArrowDown'), -1)
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { packOf, subForPack, subOf, viewOf } from './vocabRoute.ts'

test('every view has an address segment and comes back from it', () => {
  for (const v of ['learn', 'cards', 'list', 'sets', 'quiz', 'plan', 'settings'] as const) assert.equal(viewOf(subOf(v)), v, v)
  assert.equal(subOf('home'), null)
  assert.equal(viewOf(null), 'home')
  assert.equal(viewOf('nope'), 'home')
})

test('the segments are readable', () => {
  assert.equal(subOf('cards'), 'review')
  assert.equal(subOf('list'), 'words')
})

test('a word set is the sets view with the set in the address', () => {
  assert.equal(viewOf('sets/toeic-1'), 'sets')
  assert.equal(packOf('sets/toeic-1'), 'toeic-1')
  assert.equal(packOf('sets'), null)
  assert.equal(packOf(null), null)
  assert.equal(subForPack('toeic-1'), 'sets/toeic-1')
  assert.equal(subForPack(null), 'sets')
})

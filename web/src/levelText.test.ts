import test from 'node:test'
import assert from 'node:assert/strict'
import { levelText, levelTitle } from './levelText.ts'

test('an estimated level is marked with a tilde-like sign, a real one is not', () => {
  assert.equal(levelText({ level: 'B1' }), 'B1')
  assert.equal(levelText({ level: 'B1', level_estimated: false }), 'B1')
  assert.equal(levelText({ level: 'B1', level_estimated: true }), '≈B1')
})

test('the note is only for an estimate', () => {
  assert.equal(levelTitle({ level_estimated: true }, 'estimated'), 'estimated')
  assert.equal(levelTitle({}, 'estimated'), undefined)
})

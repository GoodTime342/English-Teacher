import test from 'node:test'
import assert from 'node:assert/strict'
import { levelText, levelTitle } from './levelText.ts'

test('an estimated level is marked with a tilde-like sign, a real one is not', () => {
  assert.equal(levelText({ level: 'B1' }), 'B1')
  assert.equal(levelText({ level: 'B1', level_estimated: false }), 'B1')
  assert.equal(levelText({ level: 'B1', level_estimated: true }), '≈B1')
  assert.equal(levelText({ level: 'B1', level_estimated: true, level_source: 'rank' }), '≈B1')
  assert.equal(levelText({ level: 'B1', level_estimated: true, level_source: 'entry' }), '≈B1')
  assert.equal(levelText({ level: 'B1', level_estimated: true, level_source: 'ai' }), 'B1') // rated by Gemini: no sign
})

test('the note is only for an estimate, and says when Gemini gave it', () => {
  assert.equal(levelTitle({ level_estimated: true }, 'estimated'), 'estimated')
  assert.equal(levelTitle({}, 'estimated'), undefined)
  assert.equal(levelTitle({ level_estimated: true, level_source: 'rank' }, 'by rank', 'by AI'), 'by rank')
  assert.equal(levelTitle({ level_estimated: true, level_source: 'ai' }, 'by rank', 'by AI'), 'by AI')
})

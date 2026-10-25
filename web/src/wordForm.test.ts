import test from 'node:test'
import assert from 'node:assert/strict'
import { apiErrorCode, checkWord, normalizeWord } from './wordForm.ts'

test('normalizeWord trims, squeezes spaces and lower-cases', () => {
  assert.equal(normalizeWord('  Ice   CREAM '), 'ice cream')
  assert.equal(normalizeWord('\t'), '')
})

test('checkWord accepts ordinary English words and phrases', () => {
  for (const w of ['serendipity', 'Well-known', "o'clock", 'ice  cream', 'A']) assert.equal(checkWord(w), null, w)
})

test('checkWord names the problem', () => {
  assert.equal(checkWord('   '), 'empty')
  assert.equal(checkWord('a'.repeat(81)), 'long')
  for (const w of ['x2', 'café', 'hello!', '-lead', 'trail-', 'two--dashes', "it's'", 'tiếng', '<b>']) assert.equal(checkWord(w), 'letters', w)
})

test('apiErrorCode reads the detail of a failed call', () => {
  assert.equal(apiErrorCode(new Error('409 {"detail":"already_in_list"}')), 'already_in_list')
  assert.equal(apiErrorCode(new Error('422 {"detail":[{"msg":"x"}]}')), null) // validation errors list objects, not a code
  assert.equal(apiErrorCode(new Error('500 oops')), null)
  assert.equal(apiErrorCode('network down'), null)
})

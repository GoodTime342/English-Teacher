import test from 'node:test'
import assert from 'node:assert/strict'
import { apiErrorCode, checkWord, cleanRow, normalizeLevel, normalizePos, normalizeWord } from './wordForm.ts'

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

test('normalizePos and normalizeLevel accept the usual spellings', () => {
  assert.equal(normalizePos(' Adj. '), 'adjective')
  assert.equal(normalizePos('NOUN'), 'noun')
  assert.equal(normalizePos('V'), 'verb')
  for (const bad of ['', 'thing', null, undefined, 3]) assert.equal(normalizePos(bad), null)
  assert.equal(normalizeLevel(' b2 '), 'B2')
  for (const bad of ['', 'D1', 'B', null, undefined]) assert.equal(normalizeLevel(bad), null)
})

test('cleanRow tidies a good row and names the first problem in a bad one', () => {
  assert.deepEqual(cleanRow({ word: '  Ice   Cream', pos: 'n.', level: 'a1', definition: ' cold ', example: undefined }), { row: { word: 'ice cream', pos: 'noun', level: 'A1', definition: 'cold', example: '', image: '' } })
  assert.deepEqual(cleanRow({ word: 'hello!', pos: 'noun', level: 'A1' }), { issue: 'word_invalid' })
  assert.deepEqual(cleanRow({ word: 123, pos: 'noun', level: 'A1' }), { issue: 'word_invalid' })
  assert.deepEqual(cleanRow({ word: 'a', pos: 'stuff', level: 'A1' }), { issue: 'pos_invalid' })
  assert.deepEqual(cleanRow({ word: 'a', pos: 'noun' }), { issue: 'level_invalid' })
  assert.deepEqual(cleanRow({ word: 'a', pos: 'noun', level: 'A1', example: 'x'.repeat(301) }), { issue: 'text_too_long' })
  assert.deepEqual(cleanRow({ word: 'a', pos: 'noun', level: 'A1', image: ' https://example.com/a.jpg ' }), { row: { word: 'a', pos: 'noun', level: 'A1', definition: '', example: '', image: 'https://example.com/a.jpg' } })
  for (const bad of ['http://example.com/a.jpg', 'javascript:alert(1)', 'https://a b.jpg', 'https://x.com/' + 'a'.repeat(500)]) assert.deepEqual(cleanRow({ word: 'a', pos: 'noun', level: 'A1', image: bad }), { issue: 'image_invalid' }, bad)
})

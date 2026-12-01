import test from 'node:test'
import assert from 'node:assert/strict'
import { baseForms, cleanSelection, wordsOf } from './selection.ts'

test('a selection is one to four English words, tidied', () => {
  assert.equal(cleanSelection('  surprising '), 'surprising')
  assert.equal(cleanSelection('“blockbuster”,'), 'blockbuster')
  assert.equal(cleanSelection('stock\n market'), 'stock market')
  assert.equal(cleanSelection('don’t'), "don't")
  assert.equal(cleanSelection('well-known'), 'well-known')
})

test('what is not a word or a short phrase is refused', () => {
  for (const s of ['', '   ', '335', '5 surprising things', 'đình đám', 'a b c d e', 'x'.repeat(60), '!!!']) assert.equal(cleanSelection(s), s === '5 surprising things' ? 'surprising things' : null, s)
})

test('base forms are tried after the word itself', () => {
  assert.deepEqual(baseForms('Surprising').slice(0, 3), ['surprising', 'surpris', 'surprise'])
  assert.ok(baseForms('stopped').includes('stop'))
  assert.ok(baseForms('studies').includes('study'))
  assert.ok(baseForms('listings').includes('listing'))
  assert.ok(baseForms('quickly').includes('quick'))
  assert.ok(baseForms("company's").includes('company'))
  assert.deepEqual(baseForms('taken'), ['taken', 'take'])
  assert.ok(baseForms('children').includes('child'))
  assert.deepEqual(baseForms('bus'), ['bus']) // too short to strip
  assert.equal(baseForms('glass').includes('glas'), false)
})

test('the words of a phrase are offered one by one', () => {
  assert.deepEqual(wordsOf('Stock market stock'), ['stock', 'market'])
})

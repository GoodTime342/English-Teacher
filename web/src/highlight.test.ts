import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formsMap, pieces, shortAgo } from './highlight.ts'

const forms = formsMap([{ id: 1, forms: ['council', 'councils'] }, { id: 2, forms: ["don't"] }, { id: 3, forms: ['river'] }])

test('a paragraph is cut so that the marked words are pieces of their own', () => {
  assert.deepEqual(pieces('The Council met by the river.', forms), [{ text: 'The ' }, { text: 'Council', id: 1 }, { text: ' met by the ' }, { text: 'river', id: 3 }, { text: '.' }])
})

test('the pieces always add up to the original text', () => {
  const text = 'Councils, councils; and the river! Rivers flow. Don’t stop—river.'
  assert.equal(pieces(text, forms).map((p) => p.text).join(''), text)
})

test('a spelling counts whole: a longer word that contains it is not marked, and the apostrophe may be curly', () => {
  assert.deepEqual(pieces('Riverside rivers', forms), [{ text: 'Riverside rivers' }])
  assert.deepEqual(pieces('I don’t know', forms), [{ text: 'I ' }, { text: 'don’t', id: 2 }, { text: ' know' }])
})

test('no words to mark leaves the paragraph as it is', () => {
  assert.deepEqual(pieces('Nothing here.', new Map()), [{ text: 'Nothing here.' }])
  assert.deepEqual(pieces('', forms), [{ text: '' }])
})

test('the first spelling wins when two words share one', () => {
  assert.equal(formsMap([{ id: 1, forms: ['saw'] }, { id: 2, forms: ['saw'] }]).get('saw'), 1)
})

test('how long ago in hours or days, in the language asked', () => {
  const now = Date.parse('2026-10-26T12:00:00Z')
  assert.equal(shortAgo('2026-10-26T11:30:00Z', now), 'this hour')
  assert.equal(shortAgo('2026-10-26T09:00:00Z', now), '3 hours ago')
  assert.equal(shortAgo('2026-10-24T12:00:00Z', now), '2 days ago')
})

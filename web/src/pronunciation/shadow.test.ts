import test from 'node:test'
import assert from 'node:assert/strict'
import { BY_LEVEL, MAX_WORDS, MIN_WORDS, SHADOW_LEVELS, cleanSentence, fromWords, words } from './shadow.ts'

test('a sentence can be practised when it is English and 3 to 16 words long', () => {
  assert.equal(cleanSentence('  I   like coffee. '), 'I like coffee.')
  assert.equal(cleanSentence('Two words'), null)
  assert.equal(cleanSentence('one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen'), 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen')
  assert.equal(cleanSentence('one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen'), null)
  assert.equal(cleanSentence('Tôi thích cà phê rất nhiều'), null)
  assert.equal(cleanSentence('12 34 56 78'), null) // no letters
  assert.equal(cleanSentence(''), null)
})

test('the examples of the learner\'s words are kept once each, and those that do not fit are left out', () => {
  const got = fromWords([
    { word: 'a', example: 'I like the sea very much.' },
    { word: 'b', example: 'i like the sea very much.' }, // the same sentence again
    { word: 'c', example: '' },
    { word: 'd', example: null },
    { word: 'e', example: 'Hi.' },
    { word: 'f', example: 'He runs every morning before work.' },
  ])
  assert.deepEqual(got, [{ word: 'a', sentence: 'I like the sea very much.' }, { word: 'f', sentence: 'He runs every morning before work.' }])
})

test('every sentence built in can be practised, and each level has some', () => {
  for (const level of SHADOW_LEVELS) {
    assert.ok(BY_LEVEL[level].length >= 5, level)
    for (const s of BY_LEVEL[level]) assert.equal(cleanSentence(s), s, s)
  }
  assert.ok(words('a b c') === MIN_WORDS && MAX_WORDS > MIN_WORDS)
})

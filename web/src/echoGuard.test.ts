import test from 'node:test'
import assert from 'node:assert/strict'
import { isEcho, isHerVoice, shouldInterrupt, TAIL_MS, type Said } from './echoGuard.ts'

const REPLY = "A word like 'serendipity' means a happy accident. For example: finding that book was pure serendipity."
const speaking: Said = { id: 1, text: REPLY, speaking: true, endedAt: 0 }

test('her own words coming back are an echo, even when the recogniser gets a few wrong', () => {
  assert.equal(isEcho('a word like serendipity means a happy accident', REPLY), true)
  assert.equal(isEcho('a word lie serendipity means the happy axident', REPLY), true)
  assert.equal(isEcho('finding that book was pure serendipity', REPLY), true)
})

test('her words as a recogniser writes them from a speaker: digits, other spelling, wrong words', () => {
  const said = 'I am Emma, your friendly assistant in Parlavo. I am here to help you practise English, learn new words, and check grammar. We have twenty words on your list to review today. Would you like to practise speaking now?'
  assert.equal(isEcho('I am Emma, your friendly assistant in Parlavo. I am here to help you practice English. learn new words, and check grammar. We have 20 words on the list to read.', said), true)
  assert.equal(isEcho('I am Emma your friendly assistant in Parlavo I am here to', said), true)
})

test('what the learner says is not an echo', () => {
  assert.equal(isEcho('wait stop I have a question', REPLY), false)
  assert.equal(isEcho('can you say that again please', REPLY), false)
  assert.equal(isEcho('tôi không hiểu', REPLY), false) // Vietnamese is the learner, never her
})

test('the learner talking right after her words is still heard: three or more words she never said', () => {
  assert.equal(isEcho('happy accident no wait I want a different example please', REPLY), false)
})

test('while she speaks, only words that are not hers stop her: three or more, or a word that says stop', () => {
  assert.equal(shouldInterrupt(speaking, 'a word like serendipity means', 1000), false)
  assert.equal(shouldInterrupt(speaking, 'stop', 1000), true)
  assert.equal(shouldInterrupt(speaking, 'wait a second', 1000), true)
  assert.equal(shouldInterrupt(speaking, 'hello now', 1000), false)
  assert.equal(shouldInterrupt(speaking, 'yes', 1000), false)
  assert.equal(shouldInterrupt(speaking, 'stop please I have a question', 1000), true)
  assert.equal(shouldInterrupt({ ...speaking, speaking: false, endedAt: 5 }, 'stop please I have a question', 100), false)
})

test('short made-up scraps are dropped while she speaks and just after, never later', () => {
  assert.equal(isHerVoice(speaking, 'Yes.', 1000), true)
  assert.equal(isHerVoice(speaking, 'Hello now.', 1000), true)
  assert.equal(isHerVoice(speaking, 'Stop.', 1000), false)
  const done: Said = { ...speaking, speaking: false, endedAt: 10_000 }
  assert.equal(isHerVoice(done, 'Yes.', 10_000 + TAIL_MS + 1), false)
})

test('for a moment after she stops, late echo is still dropped; later it is the learner', () => {
  const done: Said = { ...speaking, speaking: false, endedAt: 10_000 }
  assert.equal(isHerVoice(done, 'pure serendipity', 10_000 + TAIL_MS - 1), true)
  assert.equal(isHerVoice(done, 'pure serendipity', 10_000 + TAIL_MS + 1), false)
  assert.equal(isHerVoice(done, 'what does ambiguous mean', 10_500), false)
  assert.equal(isHerVoice({ ...done, text: '' }, 'anything', 10_100), false)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { matchedCount, NOTHING, progressAt, speechSpan, splitWords, syllables, wavSpan, weights, wordAtChar, wordTimes } from './karaoke.ts'
import { encodeWav } from './wav.ts'

test('words keep their punctuation and say where they start', () => {
  assert.deepEqual(splitWords("Could you tell me?  Yes, I can."), [
    { text: 'Could', start: 0 }, { text: 'you', start: 6 }, { text: 'tell', start: 10 }, { text: 'me?', start: 15 }, { text: 'Yes,', start: 20 }, { text: 'I', start: 25 }, { text: 'can.', start: 27 },
  ])
  assert.deepEqual(splitWords('  '), [])
})

test('syllables are the groups of vowels, a silent e not counted, at least one', () => {
  assert.equal(syllables('station'), 2)
  assert.equal(syllables('beautiful'), 3)
  assert.equal(syllables('make'), 1)
  assert.equal(syllables('the'), 1)
  assert.equal(syllables('table'), 2)
  assert.equal(syllables('rhythm'), 1)
  assert.equal(syllables('...'), 1)
})

test('a long word and a word before a pause take more time', () => {
  const [a, b, c] = weights(['I', 'beautiful', 'day.'])
  assert.ok(b > a * 2 && c > weights(['day'])[0])
  assert.ok(weights(['yes,'])[0] > weights(['yes'])[0] && weights(['yes.'])[0] > weights(['yes,'])[0])
})

test('the words are spread over the time spoken, one after the other, with no gaps', () => {
  const times = wordTimes(['Could', 'you', 'tell', 'me'], 1, 3)
  assert.equal(times[0].from, 1)
  assert.ok(Math.abs(times[3].to - 3) < 1e-9)
  for (let i = 1; i < times.length; i++) assert.ok(Math.abs(times[i].from - times[i - 1].to) < 1e-9)
})

test('progress says how many words are done, which one is being said and how much of it', () => {
  const times = [{ from: 1, to: 2 }, { from: 2, to: 4 }, { from: 4, to: 5 }]
  assert.deepEqual(progressAt(times, 0), NOTHING)
  assert.deepEqual(progressAt(times, 1.5), { done: 0, current: 0, fraction: 0.5 })
  assert.deepEqual(progressAt(times, 3), { done: 1, current: 1, fraction: 0.5 })
  assert.deepEqual(progressAt(times, 9), { done: 3, current: -1, fraction: 0 })
})

test('the speech is found between the silences', () => {
  const rate = 16000
  const s = new Float32Array(rate * 3) // 3 s
  for (let i = rate * 1; i < rate * 2; i++) s[i] = 0.4 * Math.sin(i / 8) // speaking from 1.0 s to 2.0 s
  const span = speechSpan(s, rate)
  assert.ok(span.start > 0.9 && span.start <= 1.0 && span.end >= 2.0 && span.end < 2.2, JSON.stringify(span))
  assert.equal(span.duration, 3)
})

test('silence has no speech: the whole recording is used', () => {
  assert.deepEqual(speechSpan(new Float32Array(16000), 16000), { start: 0, end: 1, duration: 1 })
})

test('the span is read from a WAV file too', () => {
  const rate = 16000
  const s = new Float32Array(rate * 2)
  for (let i = rate * 0.5; i < rate * 1.5; i++) s[i] = 0.5 * Math.sin(i / 6)
  const span = wavSpan(encodeWav(s, rate))
  assert.ok(Math.abs(span.duration - 2) < 0.01 && span.start > 0.4 && span.start <= 0.5 && span.end >= 1.5 && span.end < 1.7, JSON.stringify(span))
})

test('words said live are matched in order, ignoring case and punctuation, forgiving one missed word', () => {
  const target = ['Could', 'you', 'tell', 'me', 'the', 'way?']
  assert.equal(matchedCount(target, []), 0)
  assert.equal(matchedCount(target, ['could', 'you']), 2)
  assert.equal(matchedCount(target, ['uh', 'could', 'you', 'tell']), 3)
  assert.equal(matchedCount(target, ['could', 'tell']), 3) // "you" was not heard
  assert.equal(matchedCount(target, ['tell', 'me']), 0) // it starts at the first word
  assert.equal(matchedCount(target, ['could', 'you', 'tell', 'me', 'the', 'way', 'please']), 6)
})

test('the sample voice reports a character: that is a word', () => {
  const w = splitWords('Could you tell me')
  assert.equal(wordAtChar(w, 0), 0)
  assert.equal(wordAtChar(w, 7), 1)
  assert.equal(wordAtChar(w, 15), 3)
  assert.equal(wordAtChar([], 3), -1)
})

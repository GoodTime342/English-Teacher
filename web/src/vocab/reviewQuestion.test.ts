import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkTyped, gradeFor, hint, questionFor } from './reviewQuestion.ts'
import type { VocabWord } from '../types.ts'

const w = (id: number, word: string, definition = `meaning of ${word}`, over: Partial<VocabWord> = {}): VocabWord => ({ id, word, pos: 'noun', level: 'A1', phonetic: null, definition, example: `We saw a ${word} today.`, status: 'due_now', reps: 0, ...over })
const pool = [w(1, 'cat'), w(2, 'dog'), w(3, 'bird'), w(4, 'fish'), w(5, 'horse')]
const first = () => 0

test('a low level word is asked as a choice of four meanings with the right one among them', () => {
  const q = questionFor(pool[0], pool, 'auto', 0)
  assert.equal(q.kind, 'choice')
  if (q.kind !== 'choice') return
  assert.equal(q.options.length, 4)
  assert.equal(new Set(q.options).size, 4)
  assert.equal(q.options[q.answer], 'meaning of cat')
  assert.ok(!q.options.some((o, i) => i !== q.answer && o === 'meaning of cat'))
})

test('from level 3 up, in auto mode, the word is typed from its meaning with the example blanked', () => {
  const q = questionFor(pool[0], pool, 'auto', 3)
  assert.equal(q.kind, 'type')
  if (q.kind !== 'type') return
  assert.equal(q.masked, 'We saw a ____ today.')
  assert.equal(q.letters, 3)
})

test('the learner can fix the mode: always choice or always typing', () => {
  assert.equal(questionFor(pool[0], pool, 'choice', 6).kind, 'choice')
  assert.equal(questionFor(pool[0], pool, 'type', 0).kind, 'type')
})

test('too few other meanings fall back to typing, and no meaning at all to self-grading', () => {
  assert.equal(questionFor(pool[0], pool.slice(0, 3), 'choice', 0).kind, 'type')
  assert.equal(questionFor(w(9, 'sky', ''), pool, 'auto', 0).kind, 'self')
  assert.equal(questionFor(w(9, 'sky', '  '), pool, 'type', 5).kind, 'self')
})

test('wrong meanings come from other words only: not the same word, not the same meaning, same part of speech first', () => {
  const mixed = [w(1, 'run', 'move fast', { pos: 'verb' }), w(2, 'walk', 'move slowly', { pos: 'verb' }), w(3, 'jump', 'leave the ground', { pos: 'verb' }), w(4, 'table', 'a piece of furniture'), w(5, 'run', 'move fast', { pos: 'noun' }), w(6, 'skip', 'move fast')]
  const q = questionFor(mixed[0], mixed, 'choice', 0, first)
  assert.equal(q.kind, 'choice')
  if (q.kind !== 'choice') return
  assert.equal(q.options.filter((o) => o === 'move fast').length, 1) // the same word and the same meaning are not offered again
  assert.deepEqual([...q.options].sort(), ['a piece of furniture', 'leave the ground', 'move fast', 'move slowly'])
})

test('a hint gives the first letter and the length', () => {
  assert.equal(hint('think'), 't _ _ _ _')
  assert.equal(hint('ice cream'), 'i _ _   c _ _ _ _')
  assert.equal(hint("don't"), "d _ _ ' _")
})

test('typing: exact, a one letter slip in a longer word counts, otherwise wrong', () => {
  assert.equal(checkTyped('think', 'think'), 'exact')
  assert.equal(checkTyped('  Think! ', 'think'), 'exact')
  assert.equal(checkTyped('thnk', 'think'), 'close')
  assert.equal(checkTyped('thinkk', 'think'), 'close')
  assert.equal(checkTyped('cta', 'cat'), 'wrong') // a short word must be exact
  assert.equal(checkTyped('sink', 'think'), 'wrong')
  assert.equal(checkTyped('', 'think'), 'wrong')
  assert.equal(checkTyped('ice  cream', 'Ice Cream'), 'exact')
})

test('the grade: right is good, right with the hint is hard, wrong is again', () => {
  assert.deepEqual([gradeFor(true, false), gradeFor(true, true), gradeFor(false, false), gradeFor(false, true)], ['good', 'hard', 'again', 'again'])
})

test('a word with a Vietnamese meaning is asked in Vietnamese, with wrong answers in Vietnamese too', () => {
  const vi = (id: number, word: string, text: string) => w(id, word, `meaning of ${word}`, { definition_vi: text })
  const mixed = [vi(1, 'cat', 'con mèo'), vi(2, 'dog', 'con chó'), vi(3, 'bird', 'con chim'), vi(4, 'fish', 'con cá'), w(5, 'horse')]
  const q = questionFor(mixed[0], mixed, 'choice', 0)
  assert.equal(q.kind, 'choice')
  if (q.kind !== 'choice') return
  assert.equal(q.options[q.answer], 'con mèo')
  assert.ok(q.options.every((o) => o.startsWith('con ')), q.options.join(' | ')) // the English one is never among them
})

test('a word with only a Vietnamese meaning has a meaning to ask about', () => {
  const only = w(1, 'cat', '', { definition_vi: 'con mèo' })
  const q = questionFor(only, [only], 'type', 0)
  assert.equal(q.kind, 'type')
  assert.equal(q.definition, 'con mèo')
  assert.equal(questionFor(w(2, 'dog', ''), [], 'auto', 0).kind, 'self') // none at all
})

test('not enough meanings in the same language: typing instead of a lopsided choice', () => {
  const vi = w(1, 'cat', 'x', { definition_vi: 'con mèo' })
  const q = questionFor(vi, [vi, w(2, 'dog'), w(3, 'bird'), w(4, 'fish')], 'choice', 0)
  assert.equal(q.kind, 'type')
})

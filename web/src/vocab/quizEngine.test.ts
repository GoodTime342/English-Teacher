/// <reference types="node" />
// Run with: npm test   (Node's built-in test runner; no extra packages)
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildQuiz, canQuiz, checkFill, correctText, findInExample, type FillQ } from './quizEngine.ts'
import type { VocabWord } from '../types.ts'

/** A small repeatable random generator, so a failing shuffle can be reproduced. */
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const word = (id: number, w: string, pos: string, definition: string, example: string): VocabWord => ({ id, word: w, pos, level: 'B1', phonetic: null, definition, example, status: 'due_now', reps: 0 })

const WORDS: VocabWord[] = [
  word(1, 'refill', 'noun', 'Another serving of the same drink.', 'Could I get a refill, please?'),
  word(2, 'receipt', 'noun', 'A paper showing what you paid.', 'Do you need a receipt?'),
  word(3, 'reluctant', 'adjective', 'Not willing to do something.', 'She was reluctant to leave.'),
  word(4, 'deadline', 'noun', 'The latest time to finish something.', 'The deadline is Friday.'),
  word(5, 'flexibility', 'noun', 'Ability to change easily.', 'Remote work gives me flexibility.'),
  word(6, 'abandon', 'verb', 'Leave behind for good.', 'We abandoned the old car.'),
  word(7, 'budget', 'noun', 'A plan for how to spend money.', ''),
  word(8, 'gather', 'verb', 'Bring together in one place.', 'They gather every Sunday.'),
]

test('findInExample finds a word and simple inflections', () => {
  assert.deepEqual(findInExample('refill', 'Could I get a refill, please?'), { index: 14, token: 'refill' })
  assert.equal(findInExample('abandon', 'We abandoned the old car.')?.token, 'abandoned')
  assert.equal(findInExample('try', 'She tried again.')?.token, 'tried')
  assert.equal(findInExample('make', 'He is making tea.')?.token, 'making')
  assert.equal(findInExample('Gather', 'They GATHER every Sunday.')?.token, 'GATHER')
})

test('findInExample does not match inside other words, and skips tiny or missing input', () => {
  assert.equal(findInExample('car', 'The carpet is red.'), null)
  assert.equal(findInExample('go', 'We go home.'), null) // too short to blank out fairly
  assert.equal(findInExample('refill', ''), null)
  assert.equal(findInExample('refill', 'Nothing here.'), null)
})

test('a quiz has one question per word and a single correct option for each choice question', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const quiz = buildQuiz(WORDS, { count: 8, rng: seeded(seed) })
    assert.equal(quiz.length, 8)
    assert.equal(new Set(quiz.map((q) => q.id)).size, quiz.length, 'a word was asked twice')
    for (const q of quiz) {
      if (q.kind === 'fill') continue
      assert.equal(q.options.length, 4)
      assert.equal(new Set(q.options.map((o) => o.toLowerCase())).size, 4, 'duplicate options')
      const w = WORDS.find((x) => x.id === q.id)!
      assert.equal(q.options[q.answer], q.kind === 'meaning' ? w.definition : w.word)
      assert.equal(q.options.filter((o) => o === q.options[q.answer]).length, 1)
    }
  }
})

test('fill questions rebuild the original sentence and only use words whose example contains them', () => {
  const quiz = buildQuiz(WORDS, { count: 8, rng: seeded(7) })
  const fills = quiz.filter((q): q is FillQ => q.kind === 'fill')
  assert.ok(fills.length > 0)
  for (const q of fills) {
    assert.equal(q.before + q.token + q.after, q.example)
    assert.ok(q.example !== '')
  }
  const budget = quiz.find((q) => q.id === 7)!
  assert.notEqual(budget.kind, 'fill') // "budget" has no example sentence
})

test('kinds are mixed rather than all one type', () => {
  const kinds = new Set(buildQuiz(WORDS, { count: 8, rng: seeded(3) }).map((q) => q.kind))
  assert.equal(kinds.size, 3)
})

test('listen questions are left out when the device cannot speak', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const quiz = buildQuiz(WORDS, { count: 8, canSpeak: false, rng: seeded(seed) })
    assert.ok(quiz.length > 0)
    assert.ok(quiz.every((q) => q.kind !== 'listen'))
  }
})

test('words without a definition never get a meaning question, and are never offered as wrong answers', () => {
  const words = WORDS.map((w) => (w.id === 1 ? { ...w, definition: '' } : w))
  for (let seed = 1; seed <= 40; seed++) {
    for (const q of buildQuiz(words, { count: 8, rng: seeded(seed) })) {
      if (q.kind === 'meaning') {
        assert.notEqual(q.id, 1)
        assert.ok(q.options.every((o) => o.trim() !== ''))
      }
    }
  }
})

test('with too few words only fill-in questions are possible, and no words means no quiz', () => {
  assert.deepEqual(buildQuiz([], {}), [])
  const few = buildQuiz(WORDS.slice(0, 3), { rng: seeded(2) })
  assert.ok(few.length > 0)
  assert.ok(few.every((q) => q.kind === 'fill'), 'multiple choice needs three other words for wrong answers')
  const noExamples = WORDS.slice(0, 3).map((w) => ({ ...w, example: '' }))
  assert.deepEqual(buildQuiz(noExamples, { rng: seeded(2) }), [])
})

test('canQuiz needs four different words that have a definition', () => {
  assert.equal(canQuiz(WORDS), true)
  assert.equal(canQuiz(WORDS.slice(0, 3)), false)
  assert.equal(canQuiz(WORDS.slice(0, 4)), true)
  assert.equal(canQuiz(WORDS.slice(0, 4).map((w, i) => (i === 0 ? { ...w, definition: ' ' } : w))), false) // one has no definition
  assert.equal(canQuiz([...WORDS.slice(0, 3), { ...WORDS[0], id: 50, pos: 'verb' }]), false) // the same spelling twice counts once
})

test('the same spelling is asked once even if it appears as two parts of speech', () => {
  const dup = [...WORDS, word(99, 'refill', 'verb', 'Fill again.', 'Please refill the jug.')]
  for (let seed = 1; seed <= 20; seed++) {
    const quiz = buildQuiz(dup, { count: 9, rng: seeded(seed) })
    assert.ok(quiz.filter((q) => q.word === 'refill').length <= 1)
  }
})

test('the count is respected and a short word list gives a shorter quiz', () => {
  assert.equal(buildQuiz(WORDS, { count: 5, rng: seeded(1) }).length, 5)
  assert.equal(buildQuiz(WORDS, { count: 50, rng: seeded(1) }).length, WORDS.length)
})

test('the same seed gives the same quiz', () => {
  const a = JSON.stringify(buildQuiz(WORDS, { rng: seeded(11) }))
  assert.equal(a, JSON.stringify(buildQuiz(WORDS, { rng: seeded(11) })))
  assert.notEqual(a, JSON.stringify(buildQuiz(WORDS, { rng: seeded(12) })))
})

test('checkFill accepts the sentence form or the base word, ignoring case and spaces, and nothing else', () => {
  const q = buildQuiz([WORDS[5], ...WORDS.slice(0, 4)], { count: 5, rng: seeded(1) }).find((x): x is FillQ => x.kind === 'fill' && x.word === 'abandon')!
  assert.ok(q)
  assert.equal(q.token, 'abandoned')
  assert.ok(checkFill(q, 'abandoned'))
  assert.ok(checkFill(q, '  Abandon '))
  assert.ok(!checkFill(q, 'abandons'))
  assert.ok(!checkFill(q, ''))
  assert.ok(!checkFill(q, '   '))
})

test('correctText gives the answer to show after a question', () => {
  for (const q of buildQuiz(WORDS, { count: 8, rng: seeded(5) })) {
    const w = WORDS.find((x) => x.id === q.id)!
    assert.equal(correctText(q), q.kind === 'meaning' ? w.definition : q.kind === 'listen' ? w.word : q.token)
  }
})

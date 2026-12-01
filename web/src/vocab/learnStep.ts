// The learning step of a new word, as pure helpers (tested in learnStep.test.ts): the sentence with the word marked, and when the learner may
// move on from each exercise.
import { findInExample } from './quizEngine.ts'
import { checkTyped } from './reviewQuestion.ts'

export type Stage = 'intro' | 'copy' | 'recall'

/** The example split around the word in it (or an inflection of it): `{ before, token, after }`, or null when it is not there. */
export function splitExample(word: string, example: string): { before: string; token: string; after: string } | null {
  const hit = findInExample(word, example)
  return hit ? { before: example.slice(0, hit.index), token: hit.token, after: example.slice(hit.index + hit.token.length) } : null
}

/** The example with the word replaced by a gap, for the exercise that asks for it ("" when the word is not in it). */
export function gapExample(word: string, example: string): string {
  const s = splitExample(word, example)
  return s ? `${s.before}____${s.after}` : ''
}

/** Typed right (a typo of one letter in a long word counts) to move on. */
export const typedRight = (typed: string, word: string): boolean => checkTyped(typed, word) !== 'wrong'

/** Wrong answers in the recall exercise before the answer is offered (and the word must be written again). */
export const WRONG_BEFORE_ANSWER = 2

/** Shuffled copy (Fisher-Yates) with a random source that can be replaced. */
export function shuffled<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

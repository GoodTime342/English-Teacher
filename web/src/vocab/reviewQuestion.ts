// What a word is asked as in the flashcards, so the learner proves they remember it instead of grading themselves: pick the right meaning
// of the word (recognition), or type the word from its meaning (recall). Pure, so it is tested (reviewQuestion.test.ts).
import { findInExample, shuffle, type Rng } from './quizEngine.ts'
import { meaningOf, sameLanguage } from './meaning.ts'
import type { Grade } from './srs.ts'
import type { VocabWord } from '../types.ts'

export type Mode = 'auto' | 'choice' | 'type'
type Base = { id: number; word: string; pos: string; definition: string; example: string; phonetic: string | null }
export type ChoiceQ = Base & { kind: 'choice'; options: string[]; answer: number }
export type TypeQ = Base & { kind: 'type'; masked: string; letters: number }
/** A word without a meaning to ask about: shown, then the learner says whether they remembered it. */
export type SelfQ = Base & { kind: 'self' }
export type ReviewQ = ChoiceQ | TypeQ | SelfQ

/** Words of memory level 0-2 are asked as a choice (easier), 3 and up by typing, in "auto" mode. */
export const TYPE_FROM_LEVEL = 3

const base = (w: VocabWord): Base => ({ id: w.id, word: w.word, pos: w.pos, definition: meaningOf(w), example: w.example, phonetic: w.phonetic })

/** Three other meanings for the wrong answers: the same part of speech first, no repeats. */
function wrongMeanings(pool: VocabWord[], target: VocabWord, rng: Rng): string[] {
  const seen = new Set([meaningOf(target).toLowerCase()])
  const others = pool.filter((w) => w.id !== target.id && w.word.toLowerCase() !== target.word.toLowerCase() && meaningOf(w) && sameLanguage(w, target)) // the same language, or the odd one out gives the answer away
  const ranked = [...shuffle(others.filter((w) => w.pos === target.pos), rng), ...shuffle(others.filter((w) => w.pos !== target.pos), rng)]
  const out: string[] = []
  for (const w of ranked) {
    const d = meaningOf(w)
    if (!seen.has(d.toLowerCase())) {
      seen.add(d.toLowerCase())
      out.push(d)
      if (out.length === 3) break
    }
  }
  return out
}

/** The question for a word. `pool` is the learner's other words (for the wrong meanings). Falls back from choice to typing, and from
 *  both to self-grading, when the word has no meaning or there are too few other meanings. */
export function questionFor(w: VocabWord, pool: VocabWord[], mode: Mode, level: number, rng: Rng = Math.random): ReviewQ {
  const b = base(w)
  const meaning = meaningOf(w)
  if (!meaning) return { ...b, kind: 'self' }
  const wantType = mode === 'type' || (mode === 'auto' && level >= TYPE_FROM_LEVEL)
  if (!wantType) {
    const wrong = wrongMeanings(pool, w, rng)
    if (wrong.length === 3) {
      const options = shuffle([meaning, ...wrong], rng)
      return { ...b, kind: 'choice', options, answer: options.indexOf(meaning) }
    }
  }
  const hit = findInExample(w.word, w.example)
  return { ...b, kind: 'type', masked: hit ? `${w.example.slice(0, hit.index)}____${w.example.slice(hit.index + hit.token.length)}` : '', letters: w.word.replace(/\s/g, '').length }
}

/** The first letter and a dash for each of the others: "t _ _ _ _". */
export function hint(word: string): string {
  return word.split(' ').map((p) => [...p].map((c, i) => (i === 0 ? c : /[A-Za-z]/.test(c) ? '_' : c)).join(' ')).join('   ')
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9' -]/g, '').replace(/\s+/g, ' ').trim()

function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  return d[a.length][b.length]
}

/** Is what was typed the word? "exact"; "close" (one letter off in a word of five or more: a typo, counted as right); or "wrong". */
export function checkTyped(typed: string, word: string): 'exact' | 'close' | 'wrong' {
  const a = norm(typed), w = norm(word)
  if (!a) return 'wrong'
  if (a === w) return 'exact'
  return w.length >= 5 && distance(a, w) <= 1 ? 'close' : 'wrong'
}

/** The grade for an answer: right is "good" (up a level), right after taking the hint is "hard" (stays), wrong is "again". */
export function gradeFor(correct: boolean, usedHint: boolean): Grade {
  return !correct ? 'again' : usedHint ? 'hard' : 'good'
}

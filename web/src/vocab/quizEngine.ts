// Builds vocabulary quizzes from the learner's own words. Pure functions with no browser or React in them, so they can be
// tested on their own (src/vocab/quizEngine.test.ts). Three kinds of question:
//   meaning: pick the definition of a word
//   fill:    type the word missing from its example sentence
//   listen:  hear a word, pick it from four
import type { VocabWord } from '../types'

export type Rng = () => number

type Base = { id: number; word: string; definition: string; example: string }
export type MeaningQ = Base & { kind: 'meaning'; phonetic: string | null; options: string[]; answer: number }
export type FillQ = Base & { kind: 'fill'; before: string; token: string; after: string }
export type ListenQ = Base & { kind: 'listen'; options: string[]; answer: number }
export type Question = MeaningQ | FillQ | ListenQ
export type Kind = Question['kind']

const CHOICES = 4 // a correct answer plus three wrong ones
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Fisher-Yates, returning a new array. */
export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** Where `word` (or a simple inflection of it) appears in `example`, e.g. "abandon" in "We abandoned the car". */
export function findInExample(word: string, example: string): { index: number; token: string } | null {
  const w = word.trim().toLowerCase()
  if (w.length < 3 || !example) return null
  const forms = [`${escapeRe(w)}(?:s|es|ed|d|ing)?`]
  if (w.endsWith('y')) forms.push(`${escapeRe(w.slice(0, -1))}(?:ies|ied)`) // try -> tried
  if (w.endsWith('e')) forms.push(`${escapeRe(w.slice(0, -1))}ing`) // make -> making
  const m = new RegExp(`\\b(?:${forms.join('|')})\\b`, 'i').exec(example)
  return m ? { index: m.index, token: m[0] } : null
}

/** Wrong answers for `target`, taken from the other words: same part of speech first, no repeats. */
function wrongAnswers(pool: VocabWord[], target: VocabWord, text: (w: VocabWord) => string, rng: Rng): string[] {
  const seen = new Set([text(target).toLowerCase()])
  const others = pool.filter((w) => w.id !== target.id)
  const ranked = [...shuffle(others.filter((w) => w.pos === target.pos), rng), ...shuffle(others.filter((w) => w.pos !== target.pos), rng)]
  const out: string[] = []
  for (const w of ranked) {
    const t = text(w).trim()
    if (t && !seen.has(t.toLowerCase())) {
      seen.add(t.toLowerCase())
      out.push(t)
      if (out.length === CHOICES - 1) break
    }
  }
  return out
}

function withChoices(correct: string, wrong: string[], rng: Rng): { options: string[]; answer: number } {
  const options = shuffle([correct, ...wrong], rng)
  return { options, answer: options.indexOf(correct) }
}

/** A quiz is offered once there are four different words with a definition (enough for four-way questions). */
import { meaningOf, sameLanguage } from './meaning.ts'
export const MIN_QUIZ_WORDS = CHOICES
export function canQuiz(words: VocabWord[]): boolean {
  return new Set(words.filter((w) => meaningOf(w)).map((w) => w.word.trim().toLowerCase())).size >= MIN_QUIZ_WORDS
}

type Opts = { count?: number; canSpeak?: boolean; rng?: Rng }

/**
 * Up to `count` questions, one per word, mixing the kinds as evenly as the words allow.
 * Multiple-choice questions need three other words to draw wrong answers from, so a short word list can
 * only get fill-in questions (use canQuiz to decide whether to offer a quiz at all). Returns [] if nothing fits.
 */
export function buildQuiz(words: VocabWord[], { count = 10, canSpeak = true, rng = Math.random }: Opts = {}): Question[] {
  // one entry per spelling, so a word that is both noun and verb is asked once
  const seenWords = new Set<string>()
  const pool = words.filter((w) => {
    const k = w.word.trim().toLowerCase()
    if (!k || seenWords.has(k)) return false
    seenWords.add(k)
    return true
  })
  const defined = pool.filter((w) => meaningOf(w))

  const used: Record<Kind, number> = { meaning: 0, fill: 0, listen: 0 }
  const questions: Question[] = []

  for (const w of shuffle(pool, rng)) {
    if (questions.length >= count) break
    const base: Base = { id: w.id, word: w.word, definition: meaningOf(w), example: w.example }
    const tries: Record<Kind, () => Question | null> = {
      meaning: () => {
        if (!meaningOf(w)) return null
        const wrong = wrongAnswers(defined.filter((x) => sameLanguage(x, w)), w, meaningOf, rng)
        return wrong.length === CHOICES - 1 ? { ...base, kind: 'meaning', phonetic: w.phonetic, ...withChoices(meaningOf(w), wrong, rng) } : null
      },
      fill: () => {
        const hit = findInExample(w.word, w.example)
        return hit ? { ...base, kind: 'fill', before: w.example.slice(0, hit.index), token: hit.token, after: w.example.slice(hit.index + hit.token.length) } : null
      },
      listen: () => {
        if (!canSpeak) return null
        const wrong = wrongAnswers(pool, w, (x) => x.word, rng)
        return wrong.length === CHOICES - 1 ? { ...base, kind: 'listen', ...withChoices(w.word.trim(), wrong, rng) } : null
      },
    }
    // try the kind used least so far first; ties go in random order
    const order = shuffle(['meaning', 'fill', 'listen'] as Kind[], rng).sort((a, b) => used[a] - used[b])
    for (const kind of order) {
      const q = tries[kind]()
      if (q) {
        questions.push(q)
        used[kind]++
        break
      }
    }
  }
  return questions
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')

/** A typed answer is right if it is the word as it appears in the sentence, or its base form. */
export function checkFill(q: FillQ, typed: string): boolean {
  const t = norm(typed)
  return t !== '' && (t === norm(q.token) || t === norm(q.word))
}

/** What to show as the correct answer once a question has been answered. */
export function correctText(q: Question): string {
  return q.kind === 'fill' ? q.token : q.options[q.answer]
}

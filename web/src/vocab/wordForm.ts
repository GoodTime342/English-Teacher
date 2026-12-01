// Rules for a word a learner adds. The API enforces the same ones (WORD_PATTERN in api/app/schemas.py); checking here
// first only saves a round trip and lets the message appear beside the field.
import { LEVELS, type Level } from '../types.ts'

export const WORD_MAX = 80
export const TEXT_MAX = 300 // meaning and example

/** English letters, with single spaces, hyphens or apostrophes between them: "well-known", "o'clock", "ice cream". */
export const WORD_PATTERN = /^[A-Za-z]+(?:[ '-][A-Za-z]+)*$/

/** Trim, squeeze runs of spaces and lower-case, which is how the API stores it. */
export function normalizeWord(raw: string): string {
  return raw.split(/\s+/).filter(Boolean).join(' ').toLowerCase()
}

export type WordProblem = 'empty' | 'long' | 'letters'

export function checkWord(raw: string): WordProblem | null {
  const w = normalizeWord(raw)
  if (!w) return 'empty'
  if (w.length > WORD_MAX) return 'long'
  return WORD_PATTERN.test(w) ? null : 'letters'
}

/** The machine readable reason in a failed API call ("409 {\"detail\":\"already_in_list\"}"), or null. */
export function apiErrorCode(err: unknown): string | null {
  const m = /^\d{3} (\{.*\})$/s.exec(err instanceof Error ? err.message : String(err))
  if (!m) return null
  try {
    const detail = (JSON.parse(m[1]) as { detail?: unknown }).detail
    return typeof detail === 'string' ? detail : null
  } catch {
    return null
  }
}

export const POS_LIST = ['noun', 'verb', 'adjective', 'adverb', 'pronoun', 'preposition', 'conjunction', 'determiner', 'interjection', 'phrase'] as const
export type Pos = (typeof POS_LIST)[number]
const POS_ALIASES: Record<string, Pos> = { n: 'noun', v: 'verb', adj: 'adjective', adv: 'adverb', pron: 'pronoun', prep: 'preposition', conj: 'conjunction', det: 'determiner', interj: 'interjection', phr: 'phrase' }

const str = (v: unknown) => (v === undefined || v === null ? '' : String(v).trim())

/** "Adj." -> "adjective". Null when it is not a part of speech we know. */
export function normalizePos(raw: unknown): Pos | null {
  const k = str(raw).toLowerCase().replace(/\.$/, '')
  const pos = POS_ALIASES[k] ?? k
  return (POS_LIST as readonly string[]).includes(pos) ? (pos as Pos) : null
}

export function normalizeLevel(raw: unknown): Level | null {
  const k = str(raw).toUpperCase()
  return (LEVELS as string[]).includes(k) ? (k as Level) : null
}

/** Why a row cannot be added; the same codes the API reports. */
export type RowIssue = 'word_invalid' | 'pos_invalid' | 'level_invalid' | 'text_too_long' | 'image_invalid'
export type CleanRow = { word: string; pos: Pos; level: Level; definition: string; example: string; image: string }

/** Tidy a submitted word the way the API does, or say what is wrong with it. */
export function cleanRow(raw: Record<string, unknown>): { row: CleanRow } | { issue: RowIssue } {
  const word = normalizeWord(str(raw.word))
  if (checkWord(word)) return { issue: 'word_invalid' }
  const pos = normalizePos(raw.pos)
  if (!pos) return { issue: 'pos_invalid' }
  const level = normalizeLevel(raw.level)
  if (!level) return { issue: 'level_invalid' }
  const definition = str(raw.definition)
  const example = str(raw.example)
  if (definition.length > TEXT_MAX || example.length > TEXT_MAX) return { issue: 'text_too_long' }
  const image = str(raw.image) // a link to a picture: https only
  if (image && (image.length > 500 || !/^https:\/\/\S+$/.test(image))) return { issue: 'image_invalid' }
  return { row: { word, pos, level, definition, example, image } }
}

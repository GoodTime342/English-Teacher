// Rules for a word a learner adds. The API enforces the same ones (WORD_PATTERN in api/app/schemas.py); checking here
// first only saves a round trip and lets the message appear beside the field.
export const WORD_MAX = 80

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

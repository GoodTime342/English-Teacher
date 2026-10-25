// The app dictionary is the shared word list: everyone can search it, nobody can change it. A learner's own list holds the
// words they added from it (and words of their own). These helpers are pure, so they are tested on their own.

/** What was typed, the way the API reads it: spaces squeezed, lower case. */
export function normalizeQuery(raw: string): string {
  return raw.split(/\s+/).filter(Boolean).join(' ').toLowerCase()
}

/** A word split into the part the learner typed and the rest ("running", "ru" -> ["ru", "nning"]); no match, no highlight. */
export function splitMatch(word: string, query: string): [string, string] {
  const q = normalizeQuery(query)
  return q && word.toLowerCase().startsWith(q) ? [word.slice(0, q.length), word.slice(q.length)] : ['', word]
}

/** Move the highlighted suggestion with the arrow keys; -1 means none. Wraps round, and skips nothing (callers skip the unavailable ones). */
export function nextIndex(current: number, count: number, key: 'ArrowDown' | 'ArrowUp'): number {
  if (count <= 0) return -1
  if (key === 'ArrowDown') return current + 1 >= count ? 0 : current + 1
  return current <= 0 ? count - 1 : current - 1
}

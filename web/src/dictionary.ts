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

import type { DictionaryWord } from './types.ts'

/** One word with all its entries (parts of speech) together, as the lookup shows it. */
export type WordGroup = { word: string; phonetic: string | null; image: string | null; entries: DictionaryWord[] }

/** The search results grouped by word, in the order the words first appear (the API sends a word's entries together). The
 *  pronunciation and picture of the group are the first the entries have. */
export function groupByWord(items: DictionaryWord[]): WordGroup[] {
  const out: WordGroup[] = []
  const at = new Map<string, WordGroup>()
  for (const w of items) {
    let g = at.get(w.word)
    if (!g) {
      g = { word: w.word, phonetic: null, image: null, entries: [] }
      at.set(w.word, g)
      out.push(g)
    }
    g.entries.push(w)
    g.phonetic ??= w.phonetic
    g.image ??= w.image
  }
  return out
}

/** The separate meanings of a Vietnamese meaning, which the dictionary joins with "; ". */
export function senses(vi: string | null | undefined): string[] {
  return (vi ?? '').split(/;\s*/).map((s) => s.trim()).filter(Boolean)
}

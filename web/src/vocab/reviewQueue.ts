// The words of one review session: how many new and how many already-learned words the learner wants at most, and whether the new
// ones are picked at random. Pure, so it is tested on its own (reviewQueue.test.ts).
import type { VocabWord } from '../types'

export type ReviewPrefs = { newLimit: number; limit: number; random: boolean; autoSpeak: boolean; showImage: boolean; showEnglish: boolean; showExample: boolean }

export const DEFAULT_PREFS: ReviewPrefs = { newLimit: 20, limit: 100, random: false, autoSpeak: false, showImage: true, showEnglish: true, showExample: true }
export const NEW_LIMITS = [5, 10, 20, 30, 50, 100] as const
export const LIMITS = [20, 50, 100, 200, 500] as const

/** The review preferences out of the account's settings (anything missing or wrong falls back to the default). */
export function prefsOf(s: Partial<Record<string, unknown>>): ReviewPrefs {
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d)
  const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d)
  return {
    newLimit: num(s.rev_new_limit, DEFAULT_PREFS.newLimit),
    limit: num(s.rev_limit, DEFAULT_PREFS.limit),
    random: bool(s.rev_random, DEFAULT_PREFS.random),
    autoSpeak: bool(s.rev_auto_speak, DEFAULT_PREFS.autoSpeak),
    showImage: bool(s.rev_show_image, DEFAULT_PREFS.showImage),
    showEnglish: bool(s.rev_show_english, DEFAULT_PREFS.showEnglish),
    showExample: bool(s.rev_show_example, DEFAULT_PREFS.showExample),
  }
}

/** The settings (as the account keeps them) that put the review preferences back to their defaults. */
export const DEFAULT_SETTINGS = { rev_new_limit: DEFAULT_PREFS.newLimit, rev_limit: DEFAULT_PREFS.limit, rev_random: DEFAULT_PREFS.random, rev_auto_speak: DEFAULT_PREFS.autoSpeak, rev_show_image: DEFAULT_PREFS.showImage, rev_show_english: DEFAULT_PREFS.showEnglish, rev_show_example: DEFAULT_PREFS.showExample }

/** Not reviewed yet. */
export const isNew = (w: Pick<VocabWord, 'srs_level'>): boolean => (w.srs_level ?? 0) === 0

/** The ids to review now, from the words that are due (in the order they are due): the words already learned first, up to the limit,
 *  then the new ones up to theirs (shuffled first when `random`). */
export function sessionQueue(due: readonly VocabWord[], prefs: Pick<ReviewPrefs, 'newLimit' | 'limit' | 'random'>, rng: () => number = Math.random): number[] {
  const learned = due.filter((w) => !isNew(w)).slice(0, Math.max(0, prefs.limit))
  let fresh = due.filter(isNew)
  if (prefs.random) {
    fresh = [...fresh]
    for (let i = fresh.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1))
      ;[fresh[i], fresh[j]] = [fresh[j], fresh[i]]
    }
  }
  return [...learned, ...fresh.slice(0, Math.max(0, prefs.newLimit))].map((w) => w.id)
}

/** The count of words at each memory level 0 to 6 (index = level). */
export function byLevel(words: readonly Pick<VocabWord, 'srs_level'>[]): number[] {
  const out = [0, 0, 0, 0, 0, 0, 0]
  for (const w of words) out[Math.min(6, Math.max(0, w.srs_level ?? 0))]++
  return out
}

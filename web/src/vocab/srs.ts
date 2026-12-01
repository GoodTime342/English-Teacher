// Spaced repetition on the page: the six memory levels and what a grade does to a word, the same rules as api/app/services/srs.py
// (keep them in step). Pure, so it is tested (srs.test.ts); the flashcards use it to show, before a grade is chosen, when the word
// would come back, and the offline demo uses it to schedule.

export type Grade = 'again' | 'hard' | 'good' | 'easy'
export const GRADES: Grade[] = ['again', 'hard', 'good', 'easy']
export const WAIT_HOURS = [2, 24, 48, 72, 120, 192] // the wait of level 1..6, in hours
export const MAX_LEVEL = WAIT_HOURS.length
export const RELEARN_MINUTES = 10
export const LEARNED_AT_LEVEL = 3
const LAPSE_CUT = 0.1
const MIN_FACTOR = 0.6

/** Minutes until a word that is now on `level` (1-6) is due again after a success; a word often forgotten (`lapses`) comes back sooner. */
export function waitMinutes(level: number, lapses = 0): number {
  const hours = WAIT_HOURS[Math.max(1, Math.min(level, MAX_LEVEL)) - 1]
  return Math.round(hours * 60 * (level >= 2 ? Math.max(MIN_FACTOR, 1 - LAPSE_CUT * lapses) : 1))
}

export function nextLevel(level: number, grade: Grade): number {
  if (grade === 'again') return level > 0 ? Math.max(1, level - 2) : 0
  if (grade === 'hard') return Math.max(1, level)
  return Math.min(MAX_LEVEL, level + (grade === 'easy' ? 2 : 1))
}

/** What grading a word would do: its new level and when it would be due again (minutes from now). */
export function outcome(level: number, lapses: number, grade: Grade): { level: number; minutes: number } {
  const lv = nextLevel(level, grade)
  const lap = lapses + (grade === 'again' && level > 0 ? 1 : 0)
  return { level: lv, minutes: grade === 'again' ? RELEARN_MINUTES : waitMinutes(lv, lap) }
}

export const isLearned = (level: number) => level >= LEARNED_AT_LEVEL

/** A wait as a number and a unit key for the translations: 10 minutes, 2 hours, 3 days. */
export function waitParts(minutes: number): { n: number; unit: 'min' | 'hour' | 'day' } {
  if (minutes < 60) return { n: Math.max(1, Math.round(minutes)), unit: 'min' }
  if (minutes < 24 * 60) return { n: Math.round(minutes / 60), unit: 'hour' }
  return { n: Math.round(minutes / (24 * 60)), unit: 'day' }
}

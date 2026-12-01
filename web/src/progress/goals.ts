// The reasons for learning: any of GOALS and one in the learner's own words, kept in users.goal as one line ("; " between them).
// The English labels are what is stored, so the teacher and the learning path read the same text in every interface language.
import { GOALS } from '../data.ts'

export type GoalKey = (typeof GOALS)[number]['key']
export type GoalPick = { keys: GoalKey[]; other: string }

export const GOAL_SEP = '; '
export const OTHER_MAX = 60
const MAX = 200 // users.goal

/** What a saved line holds: the GOALS it names (in GOALS order) and anything else as the learner's own reason. */
export function parseGoal(text: string): GoalPick {
  const parts = text.split(';').map((p) => p.trim()).filter(Boolean)
  const keys = GOALS.filter((g) => parts.includes(g.t)).map((g) => g.key)
  const other = parts.filter((p) => !GOALS.some((g) => g.t === p)).join(', ')
  return { keys, other }
}

/** The line to save: the picked GOALS in their own order, then the learner's own reason (without the separator in it). */
export function goalText({ keys, other }: GoalPick): string {
  const own = other.replace(/;/g, ',').replace(/\s+/g, ' ').trim().slice(0, OTHER_MAX)
  return [...GOALS.filter((g) => keys.includes(g.key)).map((g) => g.t), ...(own ? [own] : [])].join(GOAL_SEP).slice(0, MAX)
}

export const toggleGoal = (keys: GoalKey[], k: GoalKey): GoalKey[] => (keys.includes(k) ? keys.filter((x) => x !== k) : [...keys, k])

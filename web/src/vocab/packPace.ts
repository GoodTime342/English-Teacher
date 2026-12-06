/** How many words of the word sets a learner wants to go through in a day, and how many they have done today. Kept in the browser: it is
 *  a pace, not a record (what was added or known is on the server). Goal 0 means no limit. */
export type Pace = { day: string; n: number; goal: number }
export const GOALS = [5, 10, 15, 20, 0] as const
export const DEFAULT_GOAL = 10
const KEY = 'talkwise.packPace'

type Store = Pick<Storage, 'getItem' | 'setItem'>
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export function readPace(store: Store, day = today()): Pace {
  let saved: Partial<Pace> = {}
  try {
    saved = JSON.parse(store.getItem(KEY) ?? '{}') ?? {}
  } catch {
    /* a broken value starts again */
  }
  const goal = typeof saved.goal === 'number' && (GOALS as readonly number[]).includes(saved.goal) ? saved.goal : DEFAULT_GOAL
  return { day, goal, n: saved.day === day && typeof saved.n === 'number' ? saved.n : 0 }
}

const write = (store: Store, p: Pace) => (store.setItem(KEY, JSON.stringify(p)), p)
/** One more word done today. */
export const bumpPace = (store: Store, day = today()) => {
  const p = readPace(store, day)
  return write(store, { ...p, n: p.n + 1 })
}
export const setPaceGoal = (store: Store, goal: number, day = today()) => write(store, { ...readPace(store, day), goal })
/** True on the word that reaches the goal (not after it, so "go on" is not stopped again at every word). */
export const reachedNow = (p: Pace) => p.goal > 0 && p.n === p.goal

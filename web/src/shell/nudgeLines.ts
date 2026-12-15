// What the study buddy says on its own: a short, kind line that nudges the learner to study or cheers what they just did. Derived from
// their own progress (nothing is sent from a server). Pure, so it is tested on its own (nudgeLines.test.ts); BuddyNudge.tsx shows it.
import type { VocabProgress } from '../types.ts'
import { greetKey } from './greeting.ts'
import type { Screen } from './notifications.ts'

export type NudgeText = 'nudge.milestone' | 'nudge.goalDone' | 'nudge.streakRisk' | 'nudge.almost' | 'nudge.back' | 'nudge.due' | 'nudge.hello.morning' | 'nudge.hello.afternoon' | 'nudge.hello.evening' | 'nudge.hello.night'
/** `id` is what "already said" is remembered by (the day is in it for the ones that come back each day); `cheer` is a celebration, which
 *  may be said at once, while a plain nudge waits its turn. */
export type Nudge = { id: string; text: NudgeText; n?: number; to: Screen; cheer: boolean }

export type NudgeInput = { progress: VocabProgress | null; due: number; hour: number; day: string }

/** How many ways each buddy has of saying each line, and which one a given line uses today: it does not change while it is on the
 *  screen, and is not the same one day after day. */
export const VARIANTS = 3
export const variant = (id: string) => 1 + [...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7) % VARIANTS

/** The event Settings fires to hear the buddy now, whatever it has said today. */
export const NUDGE_TEST = 'parlavo:nudge-test'

/** Streak lengths worth a celebration of their own. */
export const MILESTONES = [3, 7, 14, 30, 50, 100, 200, 365]

export function helloNudge(hour: number, day: string, goal: number): Nudge {
  return { id: `hello-${day}`, text: `nudge.${greetKey(hour).replace('greet.', 'hello.')}` as NudgeText, n: goal, to: 'vocab', cheer: false }
}

/** The one thing to say now, or null when there is nothing worth interrupting for. The most encouraging news first. */
export function pickNudge({ progress, due, hour, day }: NudgeInput): Nudge | null {
  if (!progress) return null
  const { today, goal, done, streak, longest, at_risk } = progress
  if (done && MILESTONES.includes(streak)) return { id: `milestone-${streak}`, text: 'nudge.milestone', n: streak, to: 'home', cheer: true }
  if (done) return { id: `goal-done-${day}`, text: 'nudge.goalDone', to: 'home', cheer: true }
  if (at_risk && streak > 0) return { id: `streak-risk-${day}`, text: 'nudge.streakRisk', n: streak, to: 'vocab', cheer: false }
  if (today > 0 && goal - today > 0 && goal - today <= 2) return { id: `almost-${day}-${goal - today}`, text: 'nudge.almost', n: goal - today, to: 'vocab', cheer: true }
  if (today === 0 && streak === 0 && longest > 0) return { id: `back-${day}`, text: 'nudge.back', to: 'vocab', cheer: false } // had a streak once, none now
  if (today === 0 && due > 0) return { id: `due-${day}`, text: 'nudge.due', n: due, to: 'vocab', cheer: false }
  if (today === 0 && goal > 0) return helloNudge(hour, day, goal)
  return null
}

const STORE = 'talkwise.nudgeSeen'
const KEEP = 40

export function seenIds(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

/** Remember that the buddy said this (the newest `KEEP` are kept). */
export function markSeen(id: string, already: string[] = seenIds()): string[] {
  const next = [...already.filter((x) => x !== id), id].slice(-KEEP)
  try {
    localStorage.setItem(STORE, JSON.stringify(next))
  } catch {
    /* storage unavailable: it may say it again after a reload */
  }
  return next
}

// What the buddy is saying right now, handed from BuddyNudge (which decides what to say) to the walking buddy (which says it, in a
// speech bubble over its head). A tiny store, so the two do not need to know each other.
import { useSyncExternalStore } from 'react'
import type { Nudge } from './nudgeLines.ts'

export type Speech = { nudge: Nudge; text: string; go: () => void; close: () => void }

let now: Speech | null = null
const listeners = new Set<() => void>()

export function say(s: Speech | null) {
  now = s
  listeners.forEach((l) => l())
}
export const useSpeech = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => now,
  )

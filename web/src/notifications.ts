// What the bell at the top right tells the learner: derived from their own progress, nothing is sent from a server. Pure, so it
// is tested on its own (notifications.test.ts); TopBar.tsx shows it.
import type { PictureProgress, VocabProgress } from './types'

export type Screen = 'home' | 'vocab' | 'settings'
/** A notification: `id` is what "read" is remembered by (it contains the day for the ones that come back each day), `text` is its
 *  text in the translations and `n` fills it in. */
export type Notice = { id: string; text: 'notif.pictures' | 'notif.picturesDone' | 'notif.due' | 'notif.goalTodo' | 'notif.goalDone' | 'notif.streakRisk' | 'notif.streak' | 'notif.buddy'; n?: number; of?: number; to: Screen }

export type NoticeInput = { progress: VocabProgress | null; due: number; hasMascot: boolean; day: string; pictures?: PictureProgress | null } // day: "2026-10-26", the learner's local date

/** The notifications for now, most useful first. */
export function buildNotices({ progress, due, hasMascot, day, pictures }: NoticeInput): Notice[] {
  const out: Notice[] = []
  // first: how the pictures of the words added lately are coming on. The numbers are in the id, so every step forward is new.
  if (pictures && pictures.recent > 0) {
    const { recent, recent_with_picture: have } = pictures
    out.push({ id: `pictures-${recent}-${have}`, text: have >= recent ? 'notif.picturesDone' : 'notif.pictures', n: have, of: recent, to: 'vocab' })
  }
  if (progress) {
    if (progress.at_risk && progress.streak > 0) out.push({ id: `streak-risk-${day}`, text: 'notif.streakRisk', n: progress.streak, to: 'vocab' })
    if (progress.done) out.push({ id: `goal-done-${day}`, text: 'notif.goalDone', to: 'home' })
    else if (progress.goal > progress.today) out.push({ id: `goal-${day}`, text: 'notif.goalTodo', n: progress.goal - progress.today, to: 'vocab' })
  }
  if (due > 0) out.push({ id: `due-${day}`, text: 'notif.due', n: due, to: 'vocab' })
  if (progress && progress.streak > 0 && progress.done) out.push({ id: `streak-${day}`, text: 'notif.streak', n: progress.streak, to: 'home' })
  if (!hasMascot) out.push({ id: 'buddy', text: 'notif.buddy', to: 'settings' })
  return out
}

const STORE = 'talkwise.notifRead'
const KEEP = 60 // how many read ids are remembered

export function readIds(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

/** Remember these as read (the newest `KEEP` are kept, so the list never grows without end). */
export function markRead(ids: string[], already: string[] = readIds()): string[] {
  const next = [...already.filter((x) => !ids.includes(x)), ...ids].slice(-KEEP)
  try {
    localStorage.setItem(STORE, JSON.stringify(next))
  } catch {
    /* storage unavailable: they stay unread after a reload */
  }
  return next
}

export const unread = (notices: Notice[], read: string[]) => notices.filter((n) => !read.includes(n.id))

/** The learner's local date as "YYYY-MM-DD" (not the UTC one: "today" must change at their midnight). */
export function localDay(d = new Date()): string {
  const p = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

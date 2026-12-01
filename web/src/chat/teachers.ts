// Picking a teacher for a practice chat: filtering the list and which one is chosen at first. Pure, so it is tested (teachers.test.ts).
import type { Teacher } from '../types'

export type GenderFilter = 'all' | 'female' | 'male'
/** The teacher's own age: younger (their age band "adult") or older ("senior"). */
export type AgeFilter = 'all' | 'younger' | 'older'

/** The teachers that match both filters, in the order given. */
export function filterTeachers(list: Teacher[], gender: GenderFilter, age: AgeFilter): Teacher[] {
  return list.filter((t) => (gender === 'all' || t.gender === gender) && (age === 'all' || (age === 'older') === (t.age_band === 'senior')))
}

/** The teacher chosen when the picker opens: the one picked last time if still offered, else the first. */
export function firstPick(list: Teacher[], lastId: string | null | undefined): string | null {
  if (lastId && list.some((t) => t.id === lastId)) return lastId
  return list[0]?.id ?? null
}

/** The teacher's initial, for the round badge shown when there is no picture. */
export const initialOf = (t: Teacher) => t.name.trim().charAt(0).toUpperCase()

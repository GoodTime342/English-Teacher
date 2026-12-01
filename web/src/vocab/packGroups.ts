// The word sets page: the sets belong to families (TOEIC, Business English, Everyday English, CEFR levels) shown under their own
// headings. A set's id starts with its family ("toeic-500", "cefr-a1"). Pure, so it is tested (packGroups.test.ts).
import type { PackSummary } from '../types.ts'

export type PackSet = { set: string; items: PackSummary[]; total: number; done: number }
export type PackFamily = { family: string; sets: PackSet[]; total: number; done: number }

export const familyOf = (set: string): string => set.split('-')[0]

/** The packages grouped into sets, and the sets into families, each in the order they first come, with the words they hold and the
 *  words the learner has dealt with (added or known). */
export function groupPacks(list: PackSummary[]): PackFamily[] {
  const families: PackFamily[] = []
  for (const p of list) {
    const f = familyOf(p.set)
    let fam = families.find((x) => x.family === f)
    if (!fam) families.push((fam = { family: f, sets: [], total: 0, done: 0 }))
    let set = fam.sets.find((x) => x.set === p.set)
    if (!set) fam.sets.push((set = { set: p.set, items: [], total: 0, done: 0 }))
    set.items.push(p)
    set.total += p.total
    set.done += p.added + p.known
    fam.total += p.total
    fam.done += p.added + p.known
  }
  return families
}

/** The look of a family's cards: an icon and a colour. */
export const FAMILY_LOOK: Record<string, { icon: string; color: string }> = {
  toeic: { icon: 'ph-certificate', color: 'var(--color-accent)' },
  business: { icon: 'ph-briefcase', color: 'var(--color-accent-2-700)' },
  general: { icon: 'ph-chats-circle', color: '#c8902a' },
  cefr: { icon: 'ph-stairs', color: '#4a56e2' },
}
export const lookOf = (family: string) => FAMILY_LOOK[family] ?? { icon: 'ph-cards', color: 'var(--color-accent)' }

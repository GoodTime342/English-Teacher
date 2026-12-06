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
  ielts: { icon: 'ph-student', color: '#2f8f83' },
}
export const lookOf = (family: string) => FAMILY_LOOK[family] ?? { icon: 'ph-cards', color: 'var(--color-accent)' }

/** The themed sets ("topic-food-a"): their own family, shown first as a shelf of cards. */
export const isTopic = (set: string): boolean => familyOf(set) === 'topic'
/** The topic of a themed set: "topic-eating-out-b2" -> "eating-out". */
export const topicOf = (set: string): string => set.replace(/^topic-/, '').replace(/-[abc]\d*$/, '')

/** Warm, distinct colours for the topic cards, the same one for every set of a topic. White icons stay readable on all of them. */
const TOPIC_COLORS = ['#a65524', '#3f6b2a', '#4a56e2', '#b0458a', '#c8902a', '#2a7f8f', '#7a4fb5', '#c0533a', '#5b7a2a', '#2f6db0']
export function topicColor(topic: string): string {
  let h = 0
  for (const c of topic) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return TOPIC_COLORS[h % TOPIC_COLORS.length]
}

/** A package's card look: a topic's own icon and colour, or its family's. */
export function lookOfPack(p: Pick<PackSummary, 'set' | 'icon'>): { icon: string; color: string } {
  return isTopic(p.set) ? { icon: `ph-${p.icon ?? 'cards'}`, color: topicColor(topicOf(p.set)) } : lookOf(familyOf(p.set))
}

/** Sets to suggest on the vocabulary page: the first (easiest) set of each topic, the ones already started first; the frequency lists
 *  when there are no topics. */
export function suggestedPacks(list: PackSummary[], n = 8): PackSummary[] {
  const topics = list.filter((p) => isTopic(p.set) && /-a1?$/.test(p.set) && p.left > 0)
  const pool = topics.length ? topics : list
  const started = (p: PackSummary) => (p.added + p.known > 0 ? 0 : 1)
  return [...pool].sort((a, b) => started(a) - started(b)).slice(0, n)
}

/** The topic shelf: one card per topic, the set to do next. Within the levels asked for (`band`, or every level), a topic's sets in
 *  order (easy first, then their parts); the card is the first one not finished, or the last when all are. `k` of `n` is its place. */
export function topicCards(list: PackSummary[], band: string | null): { pack: PackSummary; k: number; n: number }[] {
  const by = new Map<string, PackSummary[]>()
  for (const p of list) {
    if (!isTopic(p.set) || (band && p.band !== band)) continue
    const key = topicOf(p.set)
    by.set(key, [...(by.get(key) ?? []), p])
  }
  return [...by.values()].map((sets) => {
    const i = sets.findIndex((p) => p.left > 0)
    const at = i < 0 ? sets.length - 1 : i
    return { pack: sets[at], k: at + 1, n: sets.length }
  })
}

/** The order of the groups of sets in the tabs: themed sets, then the exams, then the rest. */
export const FAMILY_ORDER = ['topic', 'ielts', 'toeic', 'business', 'general', 'cefr']
export const orderFamilies = (families: PackFamily[]): PackFamily[] => {
  const at = (f: string) => (FAMILY_ORDER.includes(f) ? FAMILY_ORDER.indexOf(f) : FAMILY_ORDER.length)
  return [...families].sort((a, b) => at(a.family) - at(b.family))
}

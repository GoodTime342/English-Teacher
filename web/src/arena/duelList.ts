// The parts of the arena pages that need no server: sorting the duels, reading a friend's code from what was pasted, the timer. Pure,
// so it is tested on its own (duelList.test.ts).
import type { ArenaDuel } from '../types'

/** My duels in the three lists of the page: mine to play now (sent to me and not played, or a draft I left), waiting for the other
 *  player, and finished (decided, declined or expired), newest first as they come. */
export function duelGroups(duels: ArenaDuel[]): { toPlay: ArenaDuel[]; waiting: ArenaDuel[]; done: ArenaDuel[] } {
  const toPlay = duels.filter((d) => (d.status === 'waiting' && !d.mine && !d.played) || (d.status === 'draft' && d.mine))
  const waiting = duels.filter((d) => d.status === 'waiting' && (d.mine || d.played))
  const done = duels.filter((d) => d.status === 'done' || d.status === 'declined' || d.status === 'expired')
  return { toPlay, waiting, done }
}

/** The invite code in what someone typed or pasted: the code itself, or a link that ends with /friends/add/CODE. Upper case; null if none. */
export function codeFrom(text: string): string | null {
  const t = text.trim()
  const link = /\/friends\/add\/([A-Za-z0-9]{4,12})\/?(?:[?#].*)?$/.exec(t)
  const code = link ? link[1] : /^[A-Za-z0-9]{4,12}$/.test(t) ? t : null
  return code ? code.toUpperCase() : null
}

export const inviteLink = (origin: string, code: string) => `${origin.replace(/\/+$/, '')}/friends/add/${code}`

/** Hours (rounded up) until a duel runs out, at least 0. */
export const hoursLeft = (expires: string | null, now = Date.now()): number => (expires ? Math.max(0, Math.ceil((Date.parse(expires) - now) / 3_600_000)) : 0)

/** How many answers were right, and the total time they took in seconds (one decimal). */
export function tally(answers: { correct: boolean; ms: number }[] = []): { right: number; seconds: number } {
  return { right: answers.filter((a) => a.correct).length, seconds: Math.round(answers.reduce((s, a) => s + a.ms, 0) / 100) / 10 }
}

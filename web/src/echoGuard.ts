// The microphone stays open while the assistant reads her answer aloud, so the learner can talk over her. Without
// headphones the mic also hears her own voice, so what it "heard" is compared with what she is saying: words that are
// hers are dropped, words that are not hers stop her.

/** Speech that reaches the recogniser late (it is a moment behind the sound) is still hers for this long after she stops. */
export const TAIL_MS = 3000

export type Said = { id: number; text: string; speaking: boolean; endedAt: number }
export const NOTHING_SAID: Said = { id: 0, text: '', speaking: false, endedAt: 0 }

const words = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []

const NUMBERS: Record<string, string> = { '0': 'zero', '1': 'one', '2': 'two', '3': 'three', '4': 'four', '5': 'five', '6': 'six', '7': 'seven', '8': 'eight', '9': 'nine', '10': 'ten', '11': 'eleven', '12': 'twelve', '13': 'thirteen', '14': 'fourteen', '15': 'fifteen', '16': 'sixteen', '17': 'seventeen', '18': 'eighteen', '19': 'nineteen', '20': 'twenty', '30': 'thirty', '40': 'forty', '50': 'fifty', '100': 'hundred' }
const spell = (w: string) => NUMBERS[w] ?? w

/** One letter different, added or missing (practice / practise, word / words). Only for longer words. */
function near(a: string, b: string): boolean {
  if (a.length < 4 || b.length < 4 || Math.abs(a.length - b.length) > 1) return false
  if (a.length === b.length) { let d = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && ++d > 1) return false; return true }
  const [l, s] = a.length > b.length ? [a, b] : [b, a]
  for (let i = 0; i < l.length; i++) if (l.slice(0, i) + l.slice(i + 1) === s) return true
  return false
}

/** True when `heard` is (mostly) the words of `spoken`. A recogniser fed a voice that came through a speaker writes digits for
 *  numbers, switches spellings and gets words wrong, so those count as hers; but if it ends in three words she never said,
 *  the learner is talking too. */
export function isEcho(heard: string, spoken: string): boolean {
  const h = words(heard).map(spell)
  if (!h.length) return true // nothing to act on
  const mine = words(spoken).map(spell)
  const set = new Set(mine)
  const hers = h.map((w) => set.has(w) || mine.some((m) => near(w, m)))
  if (h.length >= 3 && !hers.slice(-3).some(Boolean)) return false
  return hers.filter(Boolean).length / h.length >= 0.6
}

/** Words that mean "stop talking", said alone. */
const STOPS = new Set(['stop', 'wait', 'pause', 'enough', 'sorry', 'hold', 'dừng', 'khoan', 'thôi', 'đợi'])
const isStop = (heard: string) => words(heard).some((w) => STOPS.has(w))

/** Is this text her own voice, or a scrap of it, coming back through the microphone? Only while she speaks and for a moment
 *  after. A recogniser fed her voice through a speaker makes up short words ("Yes.", "Hello now."), so a fragment of fewer than
 *  three words is dropped as well, unless it says stop. */
export function isHerVoice(said: Said, heard: string, now: number): boolean {
  if (!said.text || (!said.speaking && now - said.endedAt > TAIL_MS)) return false
  if (isStop(heard)) return false
  if (words(heard).length < 3) return true
  return isEcho(heard, said.text)
}

/** Should the learner's words stop her? She is speaking, and they say stop or are three or more words that are not hers. */
export function shouldInterrupt(said: Said, heard: string, now: number): boolean {
  return said.speaking && !isHerVoice(said, heard, now) && (isStop(heard) || words(heard).length >= 3)
}

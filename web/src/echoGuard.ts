// The microphone stays open while the assistant reads her answer aloud, so the learner can talk over her. Without
// headphones the mic also hears her own voice, so what it "heard" is compared with what she is saying: words that are
// hers are dropped, words that are not hers stop her.

/** Speech that reaches the recogniser late (it is a moment behind the sound) is still hers for this long after she stops. */
export const TAIL_MS = 3000

export type Said = { id: number; text: string; speaking: boolean; endedAt: number }
export const NOTHING_SAID: Said = { id: 0, text: '', speaking: false, endedAt: 0 }

const words = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []

/** True when `heard` is (mostly) the words of `spoken`: a recogniser mishears a voice that came through a speaker, so a few
 *  wrong words are allowed, but three or more words she never said mean the learner is talking too. */
export function isEcho(heard: string, spoken: string): boolean {
  const h = words(heard)
  if (!h.length) return true // nothing to act on
  const mine = new Set(words(spoken))
  const novel = h.filter((w) => !mine.has(w)).length
  return novel <= 3 && (h.length - novel) / h.length >= 0.6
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

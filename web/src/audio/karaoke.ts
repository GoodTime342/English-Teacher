// Karaoke for the pronunciation coach: the words of the sentence turn green as they are said. Said by the learner (counted from a live
// recognition while they speak, or timed from their recording when they listen to themselves) or by the sample voice (from its word
// boundaries). Pure, so it is tested (karaoke.test.ts); the browser parts are in useLiveWords.ts and CoachModal.tsx.

export type KWord = { text: string; start: number } // a word as written, and where it starts in the text

/** The words of a text as they are written (punctuation stays with its word), and where each starts. */
export function splitWords(text: string): KWord[] {
  return [...text.matchAll(/\S+/g)].map((m) => ({ text: m[0], start: m.index ?? 0 }))
}

const norm = (w: string) => w.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9']/g, '')

/** About how many syllables a word has: its groups of vowels, a silent final e not counted, at least one. */
export function syllables(word: string): number {
  const w = norm(word).replace(/'/g, '')
  if (!w) return 1
  const silentE = w.length > 2 && /[^aeiouy]e$/.test(w) && !/[^aeiouy]le$/.test(w) // "make" has one syllable, "table" two
  const groups = ((silentE ? w.slice(0, -1) : w).match(/[aeiouy]+/g) ?? []).length
  return Math.max(1, groups)
}

/** How long each word takes relative to the others: its syllables, a little for its letters, and a pause after a comma or a full stop. */
export function weights(words: string[]): number[] {
  return words.map((w) => syllables(w) + 0.12 * norm(w).length + (/[.!?]$/.test(w) ? 0.9 : /[,;:]$/.test(w) ? 0.5 : 0))
}

export type Timed = { from: number; to: number }

/** When each word is said, spread over the time the learner was speaking (from `start` to `end`, in seconds) by its weight. */
export function wordTimes(words: string[], start: number, end: number): Timed[] {
  const w = weights(words)
  const total = w.reduce((a, b) => a + b, 0) || 1
  const span = Math.max(0.1, end - start)
  let at = start
  return w.map((x) => {
    const from = at
    at += (x / total) * span
    return { from, to: at }
  })
}

export type Progress = { done: number; current: number; fraction: number }
export const NOTHING: Progress = { done: 0, current: -1, fraction: 0 }

/** How far through the words the recording is at `t` seconds: how many are finished, which one is being said and how much of it. */
export function progressAt(times: Timed[], t: number): Progress {
  let done = 0
  for (const x of times) if (t >= x.to) done++
  const current = done < times.length && t >= times[done].from ? done : -1
  const fraction = current >= 0 ? Math.min(1, (t - times[current].from) / Math.max(0.001, times[current].to - times[current].from)) : 0
  return { done, current, fraction }
}

/** Where the learner started and stopped speaking in a recording (seconds): the first and last stretch louder than the noise, a little
 *  padded. A recording with no speech at all gives the whole of it. */
export function speechSpan(samples: ArrayLike<number>, rate: number, scale = 1): { start: number; end: number; duration: number } {
  const duration = samples.length / rate
  const frame = Math.max(1, Math.round(rate * 0.02))
  const levels: number[] = []
  for (let i = 0; i + frame <= samples.length; i += frame) {
    let sum = 0
    for (let j = 0; j < frame; j++) sum += (samples[i + j] / scale) ** 2
    levels.push(Math.sqrt(sum / frame))
  }
  const peak = Math.max(0, ...levels)
  if (peak < 0.01) return { start: 0, end: duration, duration }
  const limit = Math.max(peak * 0.08, 0.008)
  const first = levels.findIndex((l) => l > limit)
  const last = levels.length - 1 - [...levels].reverse().findIndex((l) => l > limit)
  return { start: Math.max(0, (first * frame) / rate - 0.06), end: Math.min(duration, ((last + 1) * frame) / rate + 0.12), duration }
}

/** The same for a 16 bit mono WAV (what the coach sends). */
export function wavSpan(wav: Uint8Array): { start: number; end: number; duration: number } {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength)
  const rate = view.getUint32(24, true)
  const n = Math.floor((wav.byteLength - 44) / 2)
  const samples = new Int16Array(n)
  for (let i = 0; i < n; i++) samples[i] = view.getInt16(44 + i * 2, true)
  return speechSpan(samples, rate, 32768)
}

/** How many of the target's words, from the first, have been said so far: the spoken words are matched in order, and one missed word
 *  is forgiven (the recogniser mishears some). */
export function matchedCount(target: string[], spoken: string[]): number {
  const t = target.map(norm)
  let i = 0
  for (const s of spoken.map(norm)) {
    if (!s || i >= t.length) continue
    if (s === t[i]) i++
    else if (i + 1 < t.length && s === t[i + 1]) i += 2
  }
  return i
}

/** Which word the character at `at` belongs to (the last word that starts at or before it); -1 before the first. */
export function wordAtChar(words: KWord[], at: number): number {
  let found = -1
  words.forEach((w, i) => { if (w.start <= at) found = i })
  return found
}

// What Emma, the Talkwise speech bubble come to life, is doing: she leans in while the learner types or speaks, thinks before she
// answers, talks while her reply is read out, celebrates when a target word was used and helps when something needs correcting.
// Pure, so it is tested (emmaMode.test.ts). The design is "Emma Mascot" in the Talkwise design project.

export const EMMA_MODES = ['idle', 'listening', 'thinking', 'talking', 'happy', 'correcting'] as const
export type EmmaMode = (typeof EMMA_MODES)[number]

export type EmmaState = {
  /** a moment she reacts to (happy, correcting), for a second or so */
  flash?: EmmaMode | null
  /** her reply is being read out, or the voice teacher is speaking */
  talking?: boolean
  /** waiting for the reply */
  thinking?: boolean
  /** the learner is typing or speaking */
  listening?: boolean
}

/** One mode out of what is going on: a reaction first, then what she is saying, then thinking, then listening. */
export function emmaMode(s: EmmaState): EmmaMode {
  if (s.flash === 'happy' || s.flash === 'correcting') return s.flash
  if (s.talking) return 'talking'
  if (s.thinking) return 'thinking'
  if (s.listening) return 'listening'
  return 'idle'
}

/** Which of the words to practise (lower case) show up in what was said and had not before. */
export function newTargetHits(targets: string[], said: string, already: string[]): string[] {
  const text = said.toLowerCase()
  return targets.filter((w) => text.includes(w.toLowerCase()) && !already.includes(w.toLowerCase()))
}

/** How long a reply is "talked" when nothing tells us when the voice stops: about 35 ms a letter, at least 1.2 s, at most 6 s. */
export const talkMs = (text: string): number => Math.min(6000, Math.max(1200, text.length * 35))

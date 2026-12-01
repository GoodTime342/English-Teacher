// Shadowing: say a sentence along with the voice that reads it, a word behind, like an echo. What may be practised, the sentences to
// practise and the speeds. Pure, so it is tested on its own (shadow.test.ts); the browser parts are in ShadowModal.tsx.

export type Speed = 'slow' | 'normal'
export const SPEEDS: Speed[] = ['slow', 'normal']
export const SPEED_RATE: Record<Speed, number> = { slow: 0.75, normal: 1 }

export const MIN_WORDS = 3
export const MAX_WORDS = 16 // a recording is at most 12 s (useRecorder): at the slow speed 16 words and the tail still fit
export const TAIL_MS = 1200 // the recording goes on this long after the voice has finished, for the learner who is a word behind
export const START_DELAY_MS = 350 // the voice starts this long after the recording has, so the first word is not cut off

const ALLOWED = /^[A-Za-z0-9 ,.'’!?;:-]+$/

export const words = (text: string): number => text.split(/\s+/).filter(Boolean).length

/** The sentence with its spaces tidied, when it can be practised (English letters, 3 to 16 words), else null. */
export function cleanSentence(raw: string): string | null {
  const text = raw.replace(/\s+/g, ' ').trim()
  const n = words(text)
  return n >= MIN_WORDS && n <= MAX_WORDS && ALLOWED.test(text) && /[A-Za-z]/.test(text) ? text : null
}

/** The example sentences of the learner's words that can be practised, each once, in the order of the list. */
export function fromWords(list: { word: string; example?: string | null }[]): { word: string; sentence: string }[] {
  const seen = new Set<string>()
  const out: { word: string; sentence: string }[] = []
  for (const w of list) {
    const sentence = cleanSentence(w.example ?? '')
    if (!sentence || seen.has(sentence.toLowerCase())) continue
    seen.add(sentence.toLowerCase())
    out.push({ word: w.word, sentence })
  }
  return out
}

export const SHADOW_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1'] as const
export type ShadowLevel = (typeof SHADOW_LEVELS)[number]

/** Sentences to start with, by level: short and everyday at A1, longer with linked sounds and weak words further up. */
export const BY_LEVEL: Record<ShadowLevel, string[]> = {
  A1: ['My name is Anna.', 'I like coffee and tea.', 'Where is the bus stop?', 'She has two brothers.', 'Can I have some water, please?', 'We go to school by bike.', 'It is very hot today.', 'What time is it now?'],
  A2: ['I would like a table for two, please.', 'Could you tell me the way to the station?', 'I usually get up at seven o\'clock.', 'We are going to visit my grandmother on Sunday.', 'How much does this jacket cost?', 'I have lived in this city for three years.', 'Do you want to go to the cinema tonight?', 'Sorry, I did not hear what you said.'],
  B1: ['I have been learning English for about two years now.', 'If it rains tomorrow, we will stay at home and watch a film.', 'She asked me whether I could help her with the report.', 'I am not sure, but I think the meeting starts at ten.', 'The train was delayed, so I got to work late.', 'He told me that he had never been to London before.', 'Would you mind opening the window a little?', 'It depends on how much time we have this weekend.'],
  B2: ['Although the weather was terrible, we decided to carry on with the trip.', 'I wish I had spent more time practising when I was younger.', 'The new policy is likely to have a significant effect on small businesses.', 'Having finished the project, they celebrated with a quiet dinner.', 'You should have told me about the problem before it got worse.', 'She spoke so quickly that I could hardly follow what she meant.', 'The more you practise, the more natural it will sound.', 'It turned out to be much easier than any of us had expected.'],
  C1: ['Had I known how demanding the job would be, I might have thought twice.', 'The committee has yet to reach a decision on the matter.', 'Not only did she finish early, but she also helped everyone else.', 'It is hardly surprising that prices have risen so sharply this year.', 'What matters most is not how fast you speak but how clearly.'],
}

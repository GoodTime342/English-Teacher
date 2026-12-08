/** A score's tone: good from 80, close from 60, needs work below. Each tone has a colour and, for colour-blind learners,
 *  its own underline (none, dashed, wavy) wherever words are marked. */
export type Tone = 'good' | 'close' | 'work'
export const tone = (score: number): Tone => (score >= 80 ? 'good' : score >= 60 ? 'close' : 'work')

/** A colour for a score (text, rings and outlines). */
export const band = (score: number) => ({ good: 'var(--color-ok)', close: 'var(--color-warn)', work: 'var(--color-bad)' })[tone(score)]

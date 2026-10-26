// The meaning of a word as the learner is shown it: the Vietnamese one when there is one, else the English one. Many words (the open
// dictionary's) have only a Vietnamese meaning. Pure, so it is tested (meaning.test.ts).

type HasMeaning = { definition: string; definition_vi?: string | null }

/** Does the word have a Vietnamese meaning? */
export const isVi = (w: HasMeaning): boolean => !!w.definition_vi?.trim()

/** The meaning to show: Vietnamese first, else English, else "". */
export const meaningOf = (w: HasMeaning): string => w.definition_vi?.trim() || w.definition.trim()

/** The English meaning to show under the Vietnamese one, or "" when it would only repeat it or there is none. */
export const englishUnder = (w: HasMeaning): string => (isVi(w) ? w.definition.trim() : '')

/** Wrong answers must be in the same language as the right one, or the odd one out gives it away. */
export const sameLanguage = (a: HasMeaning, b: HasMeaning): boolean => isVi(a) === isVi(b)

// A word's level as shown: "B1", or "≈B1" when the app only guessed it (the word has no CEFR level of its own and Gemini has not rated it:
// the guess comes from another entry of the word or from how common it is, see api/app/services/word_level.py). A level Gemini gave is shown
// plainly, with a tooltip that says so.
export const levelText = (w: { level: string; level_estimated?: boolean; level_source?: string }): string => (w.level_estimated && w.level_source !== 'ai' ? '≈' : '') + w.level

/** The tooltip that says where an estimate comes from: `ai` when Gemini gave it, `note` otherwise. Nothing for a level of its own. */
export const levelTitle = (w: { level_estimated?: boolean; level_source?: string }, note: string, ai = note): string | undefined => (w.level_estimated ? (w.level_source === 'ai' ? ai : note) : undefined)

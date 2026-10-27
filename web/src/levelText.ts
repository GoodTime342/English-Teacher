// A word's level as shown: "B1", or "≈B1" when the app only estimated it (the word has no CEFR level of its own: the estimate is the
// level Gemini gave it, or comes from how common the word is, see api/app/services/word_level.py).
export const levelText = (w: { level: string; level_estimated?: boolean }): string => (w.level_estimated ? '≈' : '') + w.level

/** The tooltip that says where an estimate comes from: `ai` when Gemini gave it, `note` otherwise. Nothing for a level of its own. */
export const levelTitle = (w: { level_estimated?: boolean; level_source?: string }, note: string, ai = note): string | undefined => (w.level_estimated ? (w.level_source === 'ai' ? ai : note) : undefined)

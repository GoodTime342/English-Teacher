// A word's level as shown: "B1", or "≈B1" when the app only estimated it (the word has no CEFR level of its own: the estimate comes from
// how common it is, see api/app/services/word_level.py).
export const levelText = (w: { level: string; level_estimated?: boolean }): string => (w.level_estimated ? '≈' : '') + w.level

/** The tooltip that says so. */
export const levelTitle = (w: { level_estimated?: boolean }, note: string): string | undefined => (w.level_estimated ? note : undefined)

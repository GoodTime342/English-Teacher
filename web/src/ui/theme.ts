// Light / dark / follow-the-device, and Stratosphere (a sky-blue theme). Pure helpers, so they are tested on their own
// (src/ui/theme.test.ts); ThemeProvider.tsx applies the result to the page.
export type ThemePref = 'light' | 'dark' | 'stratosphere' | 'system'
export type Theme = 'light' | 'dark' | 'stratosphere'

export const THEME_PREFS: ThemePref[] = ['light', 'dark', 'stratosphere', 'system']
export const THEME_STORAGE_KEY = 'talkwise.theme'

/** The browser chrome colour (address bar on phones) for each theme; matches --color-bg. */
export const THEME_COLOR: Record<Theme, string> = { light: '#f5ead8', dark: '#1c1713', stratosphere: '#6f96f0' }

/** Anything that is not a known choice (nothing stored, a typo, an old value) means "follow the device". */
export function parsePref(value: string | null | undefined): ThemePref {
  return value === 'light' || value === 'dark' || value === 'stratosphere' ? value : 'system'
}

export function resolveTheme(pref: ThemePref, systemDark: boolean): Theme {
  return pref === 'system' ? (systemDark ? 'dark' : 'light') : pref
}

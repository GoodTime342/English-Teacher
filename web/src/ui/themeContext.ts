import { createContext, useContext } from 'react'
import type { Theme, ThemePref } from './theme'

/** The light or dark choice, shared by ThemeProvider (which keeps it) and useTheme (which reads it). */
export type ThemeCtx = { pref: ThemePref; theme: Theme; setPref: (p: ThemePref) => void }
export const Ctx = createContext<ThemeCtx | null>(null)

export function useTheme(): ThemeCtx {
  const v = useContext(Ctx)
  if (!v) throw new Error('useTheme must be used inside <ThemeProvider>')
  return v
}

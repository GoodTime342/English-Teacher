import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { THEME_COLOR, THEME_STORAGE_KEY, parsePref, resolveTheme, type Theme, type ThemePref } from './theme'

type ThemeCtx = { pref: ThemePref; theme: Theme; setPref: (p: ThemePref) => void }
const Ctx = createContext<ThemeCtx | null>(null)

function storedPref(): ThemePref {
  try {
    return parsePref(localStorage.getItem(THEME_STORAGE_KEY))
  } catch {
    return 'system'
  }
}

const query = () => (typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null)

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [pref, setPrefState] = useState<ThemePref>(storedPref)
  const [systemDark, setSystemDark] = useState(() => query()?.matches ?? false)

  // follow the device while the choice is "system"
  useEffect(() => {
    const q = query()
    if (!q) return
    const update = () => setSystemDark(q.matches)
    q.addEventListener('change', update)
    return () => q.removeEventListener('change', update)
  }, [])

  const theme = resolveTheme(pref, systemDark)
  useEffect(() => {
    document.documentElement.dataset.theme = theme // switches the colours in CSS
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme])
  }, [theme])

  const setPref = useCallback((p: ThemePref) => {
    setPrefState(p)
    try {
      localStorage.setItem(THEME_STORAGE_KEY, p)
    } catch {
      /* storage unavailable: the choice lasts for this visit */
    }
  }, [])

  const value = useMemo(() => ({ pref, theme, setPref }), [pref, theme, setPref])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useTheme(): ThemeCtx {
  const v = useContext(Ctx)
  if (!v) throw new Error('useTheme must be used inside <ThemeProvider>')
  return v
}

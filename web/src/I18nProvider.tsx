import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Ctx, STORAGE_KEY, detect, translate, type I18n, type Key, type Lang, type Vars } from './i18n'

/** Holds the interface language (stored on this device) and gives useI18n() its text. */
export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(detect)

  useEffect(() => {
    document.documentElement.lang = lang // also switches the font stack in CSS
  }, [lang])

  const setLang = useCallback((l: Lang) => {
    setLangState(l)
    try {
      localStorage.setItem(STORAGE_KEY, l)
    } catch {
      /* storage unavailable: the choice lasts for this visit */
    }
  }, [])

  const value = useMemo<I18n>(() => {
    const t = (key: Key, vars?: Vars) => translate(lang, key, vars)
    return {
      lang,
      setLang,
      locale: lang === 'vi' ? 'vi-VN' : 'en-GB',
      t,
      // The API sends Vietnamese title, description and goal with each scenario; one without them shows in English.
      scenario: (s) => (lang === 'vi' && s.i18n?.vi ? { ...s, ...s.i18n.vi } : s),
      levelName: (l) => t(`level.${l}` as Key),
    }
  }, [lang, setLang])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

import { createContext, useContext } from 'react'
import { en } from './locales/en'
import { vi } from './locales/vi'
import { buddyName } from './buddyState.ts'
import type { Level, Scenario } from './types'

export type Lang = 'en' | 'vi'
export const STORAGE_KEY = 'talkwise.lang'

/** The language the learner picked on this device, if any. */
export function storedLang(): Lang | null {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    return v === 'en' || v === 'vi' ? v : null
  } catch {
    return null
  }
}

export const detect = (): Lang => storedLang() ?? (navigator.language?.toLowerCase().startsWith('vi') ? 'vi' : 'en')

/** The API stores the interface language as a readable word. */
export const toApiLang = (l: Lang) => (l === 'vi' ? 'Vietnamese' : 'English')
export const fromApiLang = (v: string | undefined): Lang | null => (v === 'Vietnamese' ? 'vi' : v === 'English' ? 'en' : null)

export type Key = keyof typeof en

const DICT: Record<Lang, Record<Key, string>> = { en, vi }

export type Vars = Record<string, string | number>

export type I18n = {
  lang: Lang
  setLang: (l: Lang) => void
  /** Browser locale for dates and numbers. */
  locale: string
  t: (key: Key, vars?: Vars) => string
  scenario: (s: Scenario) => Scenario
  levelName: (l: Level) => string
}

/** The text of `key` in `lang` (English when it has none), with {name} filled from `vars` and {buddy} from the learner's buddy. */
export const translate = (lang: Lang, key: Key, vars?: Vars) => (DICT[lang][key] ?? en[key] ?? key).replace(/\{(\w+)\}/g, (_, k: string) => (k === 'buddy' ? buddyName() : String(vars?.[k] ?? `{${k}}`)))

export const Ctx = createContext<I18n | null>(null)

export function useI18n(): I18n {
  const v = useContext(Ctx)
  if (!v) throw new Error('useI18n must be used inside <I18nProvider>')
  return v
}

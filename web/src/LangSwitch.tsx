import { useI18n, type Lang } from './i18n'

const OPTIONS: [Lang, string][] = [
  ['en', 'English'],
  ['vi', 'Tiếng Việt'],
]

/** Language names are always written in their own language, so they stay readable after a wrong pick. */
export default function LangSwitch({ onChange }: { onChange?: (l: Lang) => void }) {
  const { lang, setLang } = useI18n()
  return (
    <div className="seg" role="group" aria-label="Language / Ngôn ngữ">
      {OPTIONS.map(([code, label], i) => (
        <button
          key={code}
          type="button"
          aria-pressed={lang === code}
          className="seg-opt"
          onClick={() => (setLang(code), onChange?.(code))}
          style={{ border: 0, borderLeft: i ? '1px solid var(--color-divider)' : 0, background: 'transparent', color: lang === code ? 'var(--color-accent)' : 'var(--color-text)', boxShadow: lang === code ? 'inset 0 0 0 1px var(--color-accent)' : 'none' }}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

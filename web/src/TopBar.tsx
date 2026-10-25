import { useCallback, useEffect, useRef, useState } from 'react'
import type { Backend } from './backend'
import { VOCAB_CHANGED } from './backend'
import { useI18n, type Key, type Lang } from './i18n'
import { buildNotices, localDay, markRead, readIds, unread, type Notice, type Screen } from './notifications'
import { useTheme } from './ThemeProvider'
import type { VocabProgress } from './types'

const LANGS: { value: Lang; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'vi', label: 'Tiếng Việt' },
]

type Open = null | 'lang' | 'notif'

/** Three round buttons at the top right of the page: the interface language, notifications (a bell with the number not yet
 *  seen) and light / dark. A menu closes with Escape or a click anywhere else. */
export default function TopBar({ backend, hasMascot, goto }: { backend: Backend; hasMascot: boolean; goto: (s: Screen) => void }) {
  const { t, lang, setLang } = useI18n()
  const { theme, setPref } = useTheme()
  const [open, setOpen] = useState<Open>(null)
  const [progress, setProgress] = useState<VocabProgress | null>(null)
  const [due, setDue] = useState(0)
  const [read, setRead] = useState<string[]>(readIds)
  const box = useRef<HTMLDivElement>(null)

  const load = useCallback(() => {
    backend.vocabProgress().then(setProgress, () => undefined)
    backend.vocab().then((v) => setDue(v.due_now), () => undefined)
  }, [backend])
  useEffect(() => {
    load()
    window.addEventListener(VOCAB_CHANGED, load) // a word was reviewed, added or removed
    window.addEventListener('focus', load) // coming back to the tab after a while
    const every = window.setInterval(load, 5 * 60_000)
    return () => {
      window.removeEventListener(VOCAB_CHANGED, load)
      window.removeEventListener('focus', load)
      window.clearInterval(every)
    }
  }, [load])

  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null)
    const click = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(null)
    window.addEventListener('keydown', key)
    window.addEventListener('mousedown', click)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('mousedown', click)
    }
  }, [open])

  const notices = buildNotices({ progress, due, hasMascot, day: localDay() })
  const fresh = unread(notices, read).length

  const toggle = (which: Exclude<Open, null>) => {
    const next = open === which ? null : which
    setOpen(next)
    // what has been looked at is read: the number goes, the list stays until the panel is closed
    if (next === 'notif') setRead(markRead(notices.map((n) => n.id)))
  }
  const go = (n: Notice) => (setOpen(null), goto(n.to))
  const dark = theme === 'dark'

  return (
    <div className="topbar" data-topbar ref={box}>
      <div className="topbar-item">
        <button type="button" className="topbar-btn" data-top-lang aria-label={t('top.lang')} aria-haspopup="menu" aria-expanded={open === 'lang'} onClick={() => toggle('lang')}>
          <i className="ph ph-translate" />
          <span className="topbar-code">{lang.toUpperCase()}</span>
        </button>
        {open === 'lang' && (
          <div className="card elev-md topbar-pop" role="menu" data-top-lang-menu style={{ padding: 6, gap: 2 }}>
            {LANGS.map((l) => (
              <button key={l.value} type="button" role="menuitemradio" aria-checked={lang === l.value} className="btn btn-ghost" data-lang-option={l.value} onClick={() => (setLang(l.value), setOpen(null))} style={{ justifyContent: 'space-between', gap: 16, color: lang === l.value ? 'var(--color-accent)' : undefined }}>
                {l.label}
                {lang === l.value && <i className="ph ph-check" />}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="topbar-item">
        <button type="button" className="topbar-btn" data-top-notif aria-label={fresh ? t('top.notifNew', { n: fresh }) : t('top.notif')} aria-haspopup="dialog" aria-expanded={open === 'notif'} onClick={() => toggle('notif')}>
          <i className="ph ph-bell" />
          {fresh > 0 && <span className="fab-badge" data-notif-badge>{fresh}</span>}
        </button>
        {open === 'notif' && (
          <div className="card elev-md topbar-pop" role="dialog" aria-label={t('top.notif')} data-top-notif-panel style={{ padding: 14, gap: 10, width: 300 }}>
            <div style={{ fontSize: 14, fontWeight: 500 }}>{t('top.notif')}</div>
            {notices.length === 0 && <div className="card-meta" data-notif-empty>{t('notif.empty')}</div>}
            {notices.map((n) => (
              <button key={n.id} type="button" className="btn btn-ghost" data-notice={n.text} onClick={() => go(n)} style={{ justifyContent: 'space-between', textAlign: 'left', gap: 12, height: 'auto', padding: '8px 10px', whiteSpace: 'normal', fontWeight: 400, fontSize: 13, lineHeight: 1.4 }}>
                <span>{t(n.text as Key, { n: n.n ?? 0 })}</span>
                <i className="ph ph-caret-right" style={{ flex: 'none' }} />
              </button>
            ))}
          </div>
        )}
      </div>

      <button type="button" className="topbar-btn" data-top-theme={theme} aria-label={t(dark ? 'top.toLight' : 'top.toDark')} title={t(dark ? 'top.toLight' : 'top.toDark')} onClick={() => setPref(dark ? 'light' : 'dark')}>
        <i className={`ph ${dark ? 'ph-sun' : 'ph-moon'}`} />
      </button>
    </div>
  )
}

import { useCallback, useEffect, useRef, useState } from 'react'
import type { Backend } from '../backend'
import { VOCAB_CHANGED } from '../backend'
import { useI18n, type Key } from '../i18n'
import FindPictures from '../pictures/FindPictures'
import Modal from '../ui/Modal'
import PictureRunChip from '../pictures/PictureRunChip'
import { buildNotices, localDay, markRead, readIds, unread, type Notice, type Screen } from './notifications'
import { useTheme } from '../ui/themeContext'
import type { ArenaInbox, PictureProgress, VocabProgress } from '../types'

type Open = null | 'notif'

/** Three round buttons at the top right of the page: the interface language (one tap switches it), light / dark and notifications
 *  (a bell with the number not yet seen). The notification panel closes with Escape or a click anywhere else. */
export default function TopBar({ backend, hasMascot, arenaOn, goto }: { backend: Backend; hasMascot: boolean; arenaOn: boolean; goto: (s: Screen) => void }) {
  const { t, lang, setLang } = useI18n()
  const { theme, setPref } = useTheme()
  const [open, setOpen] = useState<Open>(null)
  const [pics, setPics] = useState(false) // the pop-up naming the words behind the picture notice
  const [progress, setProgress] = useState<VocabProgress | null>(null)
  const [due, setDue] = useState(0)
  const [pictures, setPictures] = useState<PictureProgress | null>(null)
  const [arena, setArena] = useState<ArenaInbox | null>(null)
  const [read, setRead] = useState<string[]>(readIds)
  const box = useRef<HTMLDivElement>(null)

  const load = useCallback(() => {
    backend.vocabProgress().then(setProgress, () => undefined)
    backend.vocab().then((v) => setDue(v.due_now), () => undefined)
    backend.vocabPictures().then(setPictures, () => undefined)
    if (arenaOn) backend.arenaInbox().then(setArena, () => undefined) // the Arena is off: nothing to ask
  }, [backend, arenaOn])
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

  const notices = buildNotices({ progress, due, hasMascot, day: localDay(), pictures, arena: arenaOn ? arena : null })
  const fresh = unread(notices, read).length

  const toggle = (which: Exclude<Open, null>) => {
    const next = open === which ? null : which
    setOpen(next)
    // what has been looked at is read: the number goes, the list stays until the panel is closed
    if (next === 'notif') setRead(markRead(notices.map((n) => n.id)))
  }
  const go = (n: Notice) => (setOpen(null), n.text === 'notif.pictures' || n.text === 'notif.picturesDone' ? setPics(true) : goto(n.to))
  const dark = theme === 'dark'

  return (
    <div className="topbar" data-topbar ref={box}>
      <PictureRunChip backend={backend} onOpen={() => setPics(true)} />
      <button type="button" className="topbar-btn topbar-premium" data-top-premium aria-label={t('nav.billing')} title={t('nav.billing')} onClick={() => goto('billing')}>
        <i className="ph ph-crown" />
      </button>
      <button type="button" className="topbar-btn" data-top-lang={lang} aria-label={t('top.lang')} title={t('top.lang')} onClick={() => setLang(lang === 'en' ? 'vi' : 'en')}>
        <i className="ph ph-translate" />
        <span className="topbar-code">{lang.toUpperCase()}</span>
      </button>

      <button type="button" className="topbar-btn" data-top-theme={theme} aria-label={t(dark ? 'top.toLight' : 'top.toDark')} title={t(dark ? 'top.toLight' : 'top.toDark')} onClick={() => setPref(dark ? 'light' : 'dark')}>
        <i className={`ph ${dark ? 'ph-sun' : 'ph-moon'}`} />
      </button>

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
                <span>{t(n.text as Key, { n: n.n ?? 0, of: n.of ?? 0, name: n.name ?? '' })}</span>
                <i className="ph ph-caret-right" style={{ flex: 'none' }} />
              </button>
            ))}
          </div>
        )}
      </div>

      {pics && pictures && (
        <Modal title={t('notif.picsTitle')} onClose={() => setPics(false)} width={460}>
          <div data-pics-list style={{ display: 'flex', flexDirection: 'column' }}>
            {pictures.words.map((w) => (
              <div key={w.id} data-pics-word={w.word} data-has-picture={w.has_picture} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderBottom: '1px solid var(--color-divider)', fontSize: 14 }}>
                <i className={`ph ${w.has_picture ? 'ph-image' : 'ph-image-broken'}`} style={{ color: w.has_picture ? 'var(--color-accent)' : 'var(--color-neutral-400)', fontSize: 18 }} />
                <span style={{ flex: 1 }}>{w.word}{w.pos && <span style={{ marginLeft: 8, fontSize: 12, fontStyle: 'italic', color: 'var(--color-neutral-400)' }}>{w.pos}</span>}</span>
                <span className="card-meta">{t(w.has_picture ? 'notif.picsHave' : 'notif.picsNone')}</span>
              </div>
            ))}
          </div>
          <FindPictures backend={backend} />
          <button type="button" className="btn btn-secondary" data-pics-goto onClick={() => (setPics(false), goto('vocab'))} style={{ alignSelf: 'flex-start' }}>{t('nav.vocabulary')}</button>
        </Modal>
      )}
    </div>
  )
}

import { useCallback, useEffect, useRef, useState } from 'react'
import type { Backend } from '../backend'
import { VOCAB_CHANGED } from '../backend'
import AssistantChat from '../chat/AssistantChat'
import TalkModal from '../chat/TalkModal'
import { isMascot } from '../profile/mascots'
import FeedbackModal from './FeedbackModal'
import LookupModal from '../vocab/LookupModal'
import { useLookupFab } from '../vocab/lookupFab'
import { useI18n } from '../i18n'
import type { User, VocabProgress } from '../types'
import WordsPanel from '../vocab/WordsPanel'

const RING = 2 * Math.PI * 19

type Open = null | 'chat' | 'streak'

/** Three small round buttons at the bottom right of every screen but the chat: the chatbot assistant, today's vocabulary
 *  goal with the streak flame, and add a word. */
export default function QuickActions({ backend, user, demo, onReview, onAddOwn }: { backend: Backend; user: User; demo: boolean; onReview: () => void; onAddOwn: (word: string) => void }) {
  const { t, locale } = useI18n()
  const [open, setOpen] = useState<Open>(null)
  const [adding, setAdding] = useState(false)
  const [looking, setLooking] = useState(false)
  const [feedback, setFeedback] = useState(false)
  const [talking, setTalking] = useState(false) // the big window to talk out loud with the study buddy
  const showLookup = useLookupFab()
  const [progress, setProgress] = useState<VocabProgress | null>(null)
  const [flags, setFlags] = useState({ images: false, search: false }) // what the add form can do, asked when it opens
  const stack = useRef<HTMLDivElement>(null)
  const [chatId, setChatId] = useState<string | null>(null) // the saved conversation the turns belong to
  const [turns, setTurns] = useState<{ who: 'me' | 'ai'; text: string }[]>([]) // what was said (the greeting is added when it is shown, in the language of the moment)

  const load = useCallback(() => {
    backend.vocabProgress().then(setProgress, () => undefined)
  }, [backend])
  useEffect(() => {
    load()
    window.addEventListener(VOCAB_CHANGED, load) // a word was reviewed or added anywhere: the ring and the streak follow
    return () => window.removeEventListener(VOCAB_CHANGED, load)
  }, [load])

  // a popover closes with Escape or a click anywhere else
  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null)
    const click = (e: MouseEvent) => stack.current && !stack.current.contains(e.target as Node) && setOpen(null)
    window.addEventListener('keydown', key)
    window.addEventListener('mousedown', click)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('mousedown', click)
    }
  }, [open])

  async function openAdd() {
    setOpen(null)
    try {
      const v = await backend.vocab()
      setFlags({ images: !!v.images_enabled, search: !!v.picture_search })
    } catch {
      /* the form still works without pictures */
    }
    setAdding(true)
  }

  const goal = progress?.goal ?? 5
  const today = progress?.today ?? 0
  const done = !!progress?.done
  const streak = progress?.streak ?? 0
  const frac = Math.min(1, today / goal)
  const flame = done ? 'var(--color-accent)' : streak > 0 ? 'var(--color-accent-300)' : 'var(--color-neutral-500)'
  const toggle = (k: Exclude<Open, null>) => setOpen((o) => (o === k ? null : k))
  const message = !progress ? '' : done ? t('fab.done') : streak > 0 ? t('fab.keep', { n: goal - today }) : t('fab.start', { n: goal - today })

  return (
    <>
      <div className="fab-stack" ref={stack} data-fab-stack>
        <div className="fab-item">
          <button className="fab fab-small" data-fab="feedback" aria-label={t('fab.feedback')} title={t('fab.feedback')} onClick={() => (setOpen(null), setFeedback(true))}><i className="ph ph-flag" /></button>
        </div>

        {showLookup && (
          <div className="fab-item">
            <button className="fab" data-fab="lookup" aria-label={t('fab.lookup')} title={t('fab.lookup')} onClick={() => (setOpen(null), setLooking(true))}><i className="ph ph-magnifying-glass" /></button>
          </div>
        )}

        <div className="fab-item">
          <button className="fab" data-fab="chat" aria-label={t('fab.chat')} aria-expanded={open === 'chat'} onClick={() => toggle('chat')}><i className="ph ph-chat-circle-dots" /></button>
          {open === 'chat' && (
            <div className="fab-pop card elev-md" role="dialog" aria-label={t('fab.chatTitle')} data-fab-pop="chat">
              <strong style={{ fontSize: 15 }}>{t('fab.chatTitle')}</strong>
              <AssistantChat backend={backend} buddy={isMascot(user.settings.mascot) ? user.settings.mascot : 'pip'} turns={turns} setTurns={setTurns} chatId={chatId} setChatId={setChatId} />
            </div>
          )}
        </div>

        <div className="fab-item">
          <button className="fab" data-fab="talk" aria-label={t('fab.talk')} title={t('fab.talk')} onClick={() => (setOpen(null), setTalking(true))}><i className="ph ph-microphone" /></button>
        </div>

        <div className="fab-item">
          <button className="fab" data-fab="streak" data-done={done} aria-label={`${t('fab.streak')}: ${t('fab.today', { done: today, goal })}`} aria-expanded={open === 'streak'} onClick={() => toggle('streak')}>
            <svg viewBox="0 0 44 44" width="44" height="44" aria-hidden style={{ position: 'absolute', inset: -1, transform: 'rotate(-90deg)' }}>
              <circle cx="22" cy="22" r="19" fill="none" stroke="var(--color-divider)" strokeWidth="3" />
              <circle data-ring cx="22" cy="22" r="19" fill="none" stroke="var(--color-accent)" strokeWidth="3" strokeLinecap="round" strokeDasharray={RING} strokeDashoffset={RING * (1 - frac)} style={{ transition: 'stroke-dashoffset .4s' }} />
            </svg>
            <i className="ph ph-fire" style={{ color: flame, position: 'relative' }} />
            {streak > 0 && <span className="fab-badge" data-streak-count>{streak}</span>}
          </button>
          {open === 'streak' && progress && (
            <div className="fab-pop card elev-md" role="dialog" aria-label={t('fab.streak')} data-fab-pop="streak">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <i className="ph ph-fire" style={{ color: flame, fontSize: 22 }} />
                <strong style={{ fontSize: 15 }} data-streak-title>{streak > 0 ? t('fab.streakDays', { n: streak }) : t('fab.streak')}</strong>
              </div>
              <div style={{ fontSize: 13 }} data-today>{t('fab.today', { done: today, goal })}</div>
              <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={goal} aria-valuenow={Math.min(today, goal)} style={{ height: 6, borderRadius: 3, background: 'var(--color-neutral-800)', overflow: 'hidden' }}>
                <div style={{ width: `${frac * 100}%`, height: '100%', background: 'var(--color-accent)', transition: 'width .4s' }} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }} data-week>
                {progress.week.map((d) => (
                  <span key={d.date} data-day-met={d.met} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, fontSize: 10, color: 'var(--color-neutral-400)' }}>
                    <i className="ph ph-fire" style={{ fontSize: 18, color: d.met ? 'var(--color-accent)' : 'var(--color-neutral-700)' }} />
                    {new Date(d.date + 'T12:00:00').toLocaleDateString(locale, { weekday: 'short' })}
                  </span>
                ))}
              </div>
              <div style={{ fontSize: 12, color: progress.at_risk ? 'var(--color-accent-300)' : 'var(--color-neutral-400)' }} data-message>{message}</div>
              {progress.longest > 0 && <div className="card-meta">{t(progress.longest === 1 ? 'fab.longest1' : 'fab.longest', { n: progress.longest })}</div>}
              {!done && <button className="btn btn-primary" data-fab-review onClick={() => (setOpen(null), onReview())}>{t('fab.review')}</button>}
            </div>
          )}
        </div>

        <div className="fab-item">
          <button className="fab fab-primary" data-fab="add" aria-label={t('fab.add')} onClick={openAdd}><i className="ph ph-plus" /></button>
        </div>
      </div>

      {talking && <TalkModal backend={backend} user={user} demo={demo} onClose={() => setTalking(false)} />}
      {feedback && <FeedbackModal backend={backend} onClose={() => setFeedback(false)} />}
      {looking && <LookupModal backend={backend} onAddOwn={onAddOwn} onClose={() => setLooking(false)} />}

      {adding && (
        <div data-add-modal style={{ position: 'fixed', inset: 0, zIndex: 55, background: 'rgba(0,0,0,.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onMouseDown={(e) => e.target === e.currentTarget && setAdding(false)}>
          <div style={{ width: 'min(640px, 100%)', maxHeight: '92vh', overflowY: 'auto' }} onKeyDown={(e) => e.key === 'Escape' && setAdding(false)}>
            <WordsPanel backend={backend} imagesEnabled={flags.images} pictureSearch={flags.search} onAdded={() => undefined} onClose={() => setAdding(false)} />
          </div>
        </div>
      )}
    </>
  )
}

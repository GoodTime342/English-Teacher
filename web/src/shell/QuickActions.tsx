import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Backend } from '../backend'
import AssistantChat from '../chat/AssistantChat'
import TalkModal from '../chat/TalkModal'
import { isMascot } from '../profile/mascots'
import Mascot from '../profile/Mascot'
import { buddyName } from '../buddyState.ts'
import { useBuddyWalk } from '../profile/useBuddyWalk'
import FeedbackModal from './FeedbackModal'
import LookupModal from '../vocab/LookupModal'
import { useLookupFab } from '../vocab/lookupFab'
import { useI18n } from '../i18n'
import type { User } from '../types'
import '../chat/assistant.css'

const DOCKED = '(min-width: 1200px)'

/** The dictionary and assistant in the website toolbar. The same lookup is available with Cmd/Ctrl+K. */
export default function QuickActions({ backend, user, demo, assistantHost, onAddOwn }: { backend: Backend; user: User; demo: boolean; assistantHost: HTMLDivElement | null; onAddOwn: (word: string) => void }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [looking, setLooking] = useState(false)
  const [feedback, setFeedback] = useState(false)
  const [talking, setTalking] = useState(false) // the big window to talk out loud with the study buddy
  const showLookup = useLookupFab()
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDialogElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  const [chatId, setChatId] = useState<string | null>(null) // the saved conversation the turns belong to
  const [turns, setTurns] = useState<{ who: 'me' | 'ai'; text: string }[]>([]) // what was said (the greeting is added when it is shown, in the language of the moment)

  function closeAssistant() {
    setOpen(false)
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
  }

  useLayoutEffect(() => {
    const dialog = panel.current
    if (!open || !assistantHost || !dialog) return
    const docked = window.matchMedia(DOCKED)
    const viewport = window.visualViewport
    const fitSheet = () => {
      if (docked.matches || !viewport) return
      // The layout viewport may stay the same size when the keyboard opens.
      dialog.style.setProperty('--buddy-viewport-height', `${viewport.height}px`)
      dialog.style.setProperty('--buddy-keyboard-inset', `${Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)}px`)
    }
    const place = () => {
      if (dialog.open) dialog.close()
      if (docked.matches) {
        dialog.show()
        dialog.querySelector<HTMLInputElement>('[data-asst-input]')?.focus({ preventScroll: true })
      } else {
        fitSheet()
        dialog.showModal()
        close.current?.focus({ preventScroll: true })
      }
    }
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (!dialog.matches(':modal') && document.querySelector('[data-modal], [aria-modal="true"]')) return
      event.preventDefault()
      closeAssistant()
    }
    place()
    docked.addEventListener('change', place)
    viewport?.addEventListener('resize', fitSheet)
    viewport?.addEventListener('scroll', fitSheet)
    window.addEventListener('keydown', key)
    return () => {
      dialog.close()
      docked.removeEventListener('change', place)
      viewport?.removeEventListener('resize', fitSheet)
      viewport?.removeEventListener('scroll', fitSheet)
      window.removeEventListener('keydown', key)
    }
  }, [open, assistantHost])

  // Cmd/Ctrl+K opens the look-up from anywhere, even while typing
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen(false)
        setLooking(true)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  const buddy = isMascot(user.settings.mascot) ? user.settings.mascot : 'pip'
  const lively = useBuddyWalk(user.settings, () => undefined).on && isMascot(user.settings.mascot) // the buddy waits on the button; off, a plain chat icon
  const name = buddyName()
  return (
    <>
      <div className="fab-stack" data-fab-stack data-no-shot>
        <div className="fab-row">
          {showLookup && (
            <button type="button" className="fab-search" data-fab="lookup" aria-label={t('fab.lookup')} title={`${t('fab.lookup')} (${navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl+'}K)`} onClick={() => (setOpen(false), setLooking(true))}>
              <i className="ph ph-magnifying-glass" aria-hidden />
              <span className="fab-lookup-label">{t('fab.lookup')}</span>
            </button>
          )}
          <button ref={trigger} type="button" className="fab-ask" data-fab="chat" aria-expanded={open} aria-controls={open ? 'buddy-panel' : undefined} aria-haspopup="dialog" aria-label={t('ask.open', { name })} onClick={() => setOpen(!open)}>
            <span className="fab-ask-face">{lively ? <span className="mascot-idle" style={{ display: 'grid' }}><Mascot id={buddy} size={32} label="" /></span> : <i className="ph ph-chat-circle-dots" />}</span>
            <span className="fab-ask-label">{t('ask.open', { name })}</span>
          </button>
        </div>
      </div>

      {open && assistantHost && createPortal(
        <dialog ref={panel} id="buddy-panel" className="buddy-panel" aria-labelledby="buddy-panel-title" data-fab-pop="chat" data-no-shot
          onCancel={(event) => (event.preventDefault(), closeAssistant())}
          onClick={(event) => {
            if (event.target !== event.currentTarget) return
            const bounds = event.currentTarget.getBoundingClientRect()
            if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) closeAssistant()
          }}
        >
          <header className="buddy-panel-head">
            <div className="buddy-panel-top">
              <i className="ph ph-chats-circle" aria-hidden />
              <h2 id="buddy-panel-title">{t('ask.open', { name })}</h2>
              <button type="button" className="ask-icon" data-fab="feedback" aria-label={t('fab.feedback')} title={t('fab.feedback')} onClick={() => (setOpen(false), setFeedback(true))}><i className="ph ph-flag" aria-hidden /></button>
              <button ref={close} type="button" className="ask-icon" aria-label={t('common.close')} onClick={closeAssistant}><i className="ph ph-x" aria-hidden /></button>
            </div>
            <button type="button" className="ask-act" data-fab="talk" onClick={() => (setOpen(false), setTalking(true))}><i className="ph ph-microphone" aria-hidden />{t('fab.talk')}</button>
          </header>
          <AssistantChat backend={backend} buddy={buddy} turns={turns} setTurns={setTurns} chatId={chatId} setChatId={setChatId} />
        </dialog>, assistantHost,
      )}

      {talking && <TalkModal backend={backend} user={user} demo={demo} onClose={() => setTalking(false)} />}
      {feedback && <FeedbackModal backend={backend} onClose={() => setFeedback(false)} />}
      {looking && <LookupModal backend={backend} onAddOwn={onAddOwn} onClose={() => setLooking(false)} />}

    </>
  )
}

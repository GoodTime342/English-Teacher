import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Backend } from '../backend'
import AssistantChat from '../chat/AssistantChat'
import TalkModal from '../chat/TalkModal'
import { isMascot } from '../profile/mascots'
import Mascot from '../profile/Mascot'
import { buddyName } from '../buddyState.ts'
import FeedbackModal from './FeedbackModal'
import LookupModal from '../vocab/LookupModal'
import { useLookupFab } from '../vocab/lookupFab'
import { useI18n } from '../i18n'
import type { User } from '../types'
import '../chat/assistant.css'

const FLOATING = '(min-width: 761px)'

/** The toolbar dictionary and the floating study buddy. Cmd/Ctrl+K also opens the dictionary. */
export default function QuickActions({ backend, user, demo, assistantHost, onAddOwn }: { backend: Backend; user: User; demo: boolean; assistantHost: HTMLDivElement | null; onAddOwn: (word: string) => void }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [looking, setLooking] = useState(false)
  const [feedback, setFeedback] = useState(false)
  const [talking, setTalking] = useState(false) // the big window to talk out loud with the study buddy
  const showLookup = useLookupFab()
  const trigger = useRef<HTMLButtonElement>(null)
  const lookupTrigger = useRef<HTMLButtonElement>(null)
  const lookupReturn = useRef<HTMLElement | null>(null)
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
    const floating = window.matchMedia(FLOATING)
    const viewport = window.visualViewport
    const fitSheet = () => {
      if (floating.matches || !viewport) return
      // The layout viewport may stay the same size when the keyboard opens.
      dialog.style.setProperty('--buddy-viewport-height', `${viewport.height}px`)
      dialog.style.setProperty('--buddy-keyboard-inset', `${Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)}px`)
    }
    const place = () => {
      if (dialog.open) dialog.close()
      if (floating.matches) {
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
    floating.addEventListener('change', place)
    viewport?.addEventListener('resize', fitSheet)
    viewport?.addEventListener('scroll', fitSheet)
    window.addEventListener('keydown', key)
    return () => {
      dialog.close()
      floating.removeEventListener('change', place)
      viewport?.removeEventListener('resize', fitSheet)
      viewport?.removeEventListener('scroll', fitSheet)
      window.removeEventListener('keydown', key)
    }
  }, [open, assistantHost])

  const openLookup = useCallback(() => {
    const active = document.activeElement
    lookupReturn.current = active instanceof HTMLElement && active !== document.body && !panel.current?.contains(active) ? active : null
    setOpen(false)
    setLooking(true)
  }, [])

  function closeLookup() {
    setLooking(false)
    requestAnimationFrame(() => {
      const previous = lookupReturn.current
      const target = previous?.isConnected ? previous : lookupTrigger.current ?? trigger.current
      target?.focus({ preventScroll: true })
    })
  }

  // Cmd/Ctrl+K opens the look-up from anywhere, even while typing.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (!looking) openLookup()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [looking, openLookup])

  const buddy = isMascot(user.settings.mascot) ? user.settings.mascot : 'pip'
  const name = buddyName()
  const ask = t('ask.open', { name })
  const mac = navigator.platform.startsWith('Mac')
  return (
    <>
      {showLookup && (
        <button ref={lookupTrigger} type="button" className="lookup-launcher" data-fab="lookup" data-no-shot aria-haspopup="dialog" aria-label={t('fab.lookup')} aria-keyshortcuts={mac ? 'Meta+K' : 'Control+K'} onClick={openLookup}>
          <i className="ph ph-magnifying-glass" aria-hidden />
          <span className="lookup-launcher-label">{t('fab.lookup')}</span>
          <kbd aria-hidden>{mac ? '⌘ K' : 'Ctrl K'}</kbd>
        </button>
      )}

      {assistantHost && createPortal(
        <>
          <button ref={trigger} type="button" className="buddy-launcher" data-fab="chat" data-no-shot aria-expanded={open} aria-controls={open ? 'buddy-panel' : undefined} aria-haspopup="dialog" aria-label={open ? t('common.close') : ask} onClick={() => setOpen(!open)}>
            <span className="buddy-launcher-face" aria-hidden>
              {open ? <i className="ph ph-x" /> : <Mascot id={buddy} size={42} label="" />}
            </span>
            {!open && <span className="buddy-launcher-label" aria-hidden>{ask}</span>}
          </button>
          {open && (
            <dialog ref={panel} id="buddy-panel" className="buddy-panel" aria-labelledby="buddy-panel-title" data-fab-pop="chat" data-no-shot
              onCancel={(event) => (event.preventDefault(), closeAssistant())}
              onClick={(event) => {
                if (!event.currentTarget.matches(':modal') || event.target !== event.currentTarget) return
                const bounds = event.currentTarget.getBoundingClientRect()
                if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) closeAssistant()
              }}
            >
              <AssistantChat backend={backend} buddy={buddy} title={ask} turns={turns} setTurns={setTurns} chatId={chatId} setChatId={setChatId} actions={(
                <>
                  <button type="button" className="ask-icon ask-voice" data-fab="talk" aria-label={t('fab.talk')} title={t('fab.talk')} onClick={() => (setOpen(false), setTalking(true))}><i className="ph ph-microphone" aria-hidden /></button>
                  <button type="button" className="ask-icon" data-fab="feedback" aria-label={t('fab.feedback')} title={t('fab.feedback')} onClick={() => (setOpen(false), setFeedback(true))}><i className="ph ph-flag" aria-hidden /></button>
                  <button ref={close} type="button" className="ask-icon" aria-label={t('common.close')} onClick={closeAssistant}><i className="ph ph-x" aria-hidden /></button>
                </>
              )} />
            </dialog>
          )}
          {talking && <TalkModal backend={backend} user={user} demo={demo} onClose={() => setTalking(false)} />}
          {feedback && <FeedbackModal backend={backend} onClose={() => setFeedback(false)} />}
          {looking && <LookupModal backend={backend} onAddOwn={onAddOwn} onClose={closeLookup} />}
        </>, assistantHost,
      )}
    </>
  )
}

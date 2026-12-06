import { useEffect, useRef, useState } from 'react'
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

type Open = null | 'chat'

/** Two buttons at the bottom right of every screen but the chat: a round look-up button (searching a word must always be one tap
 *  away; also Cmd/Ctrl+K, and it can be hidden in Settings) and "Ask Pip" (the learner's study buddy), which opens the chatbot
 *  assistant with "talk out loud" above the chat and a small feedback flag in its header. */
export default function QuickActions({ backend, user, demo, onAddOwn }: { backend: Backend; user: User; demo: boolean; onAddOwn: (word: string) => void }) {
  const { t } = useI18n()
  const [open, setOpen] = useState<Open>(null)
  const [looking, setLooking] = useState(false)
  const [feedback, setFeedback] = useState(false)
  const [talking, setTalking] = useState(false) // the big window to talk out loud with the study buddy
  const showLookup = useLookupFab()
  const stack = useRef<HTMLDivElement>(null)
  const [chatId, setChatId] = useState<string | null>(null) // the saved conversation the turns belong to
  const [turns, setTurns] = useState<{ who: 'me' | 'ai'; text: string }[]>([]) // what was said (the greeting is added when it is shown, in the language of the moment)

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

  // Cmd/Ctrl+K opens the look-up from anywhere, even while typing
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen(null)
        setLooking(true)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  const buddy = isMascot(user.settings.mascot) ? user.settings.mascot : 'pip'
  const lively = useBuddyWalk(user.settings, () => undefined).on && isMascot(user.settings.mascot) // the buddy waits on the button; off, a plain chat icon
  const name = buddyName()
  const act = (k: string, icon: string, label: string, run: () => void) => (
    <button type="button" className="ask-act" data-fab={k} onClick={() => (setOpen(null), run())}><i className={`ph ${icon}`} />{label}</button>
  )

  return (
    <>
      <div className="fab-stack" ref={stack} data-fab-stack data-no-shot>
        {open === 'chat' && (
          <div className="fab-pop card elev-lg" role="dialog" aria-label={t('fab.chatTitle')} data-fab-pop="chat">
            <div className="ask-head">
              <Mascot id={buddy} size={36} label="" />
              <strong style={{ fontSize: 16, flex: 1 }}>{t('ask.open', { name })}</strong>
              <button type="button" className="ask-icon" data-fab="feedback" aria-label={t('fab.feedback')} title={t('fab.feedback')} onClick={() => (setOpen(null), setFeedback(true))}><i className="ph ph-flag" /></button>
              <button type="button" className="btn btn-ghost" aria-label={t('common.close')} onClick={() => setOpen(null)} style={{ minWidth: 40, minHeight: 40, padding: 0 }}><i className="ph ph-x" /></button>
            </div>
            <div className="ask-acts" role="group" aria-label={t('ask.actions')}>
              {act('talk', 'ph-microphone', t('fab.talk'), () => setTalking(true))}
            </div>
            <AssistantChat backend={backend} buddy={buddy} turns={turns} setTurns={setTurns} chatId={chatId} setChatId={setChatId} />
          </div>
        )}
        <div className="fab-row">
        {showLookup && (
          <button type="button" className="fab-search" data-fab="lookup" aria-label={t('fab.lookup')} title={`${t('fab.lookup')} (${navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl+'}K)`} onClick={() => (setOpen(null), setLooking(true))}>
            <i className="ph ph-magnifying-glass" />
          </button>
        )}
        <button type="button" className="fab-ask" data-fab="chat" aria-expanded={open === 'chat'} aria-haspopup="dialog" onClick={() => setOpen((o) => (o === 'chat' ? null : 'chat'))}>
          <span className="fab-ask-face">{lively ? <span className="mascot-idle" style={{ display: 'grid' }}><Mascot id={buddy} size={32} label="" /></span> : <i className="ph ph-chat-circle-dots" />}</span>
          <span className="fab-ask-label">{t('ask.open', { name })}</span>
        </button>
        </div>
      </div>

      {talking && <TalkModal backend={backend} user={user} demo={demo} onClose={() => setTalking(false)} />}
      {feedback && <FeedbackModal backend={backend} onClose={() => setFeedback(false)} />}
      {looking && <LookupModal backend={backend} onAddOwn={onAddOwn} onClose={() => setLooking(false)} />}

    </>
  )
}

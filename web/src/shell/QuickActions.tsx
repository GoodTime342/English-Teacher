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
import WordsPanel from '../vocab/WordsPanel'

type Open = null | 'chat'

/** One button at the bottom right of every screen but the chat: "Ask Pip" (the learner's study buddy). It opens the chatbot
 *  assistant, with the other quick actions in a row above it: talk out loud, look up a word, add a word and send feedback.
 *  The streak lives in the side menu and on the home page. */
export default function QuickActions({ backend, user, demo, onAddOwn }: { backend: Backend; user: User; demo: boolean; onAddOwn: (word: string) => void }) {
  const { t } = useI18n()
  const [open, setOpen] = useState<Open>(null)
  const [adding, setAdding] = useState(false)
  const [looking, setLooking] = useState(false)
  const [feedback, setFeedback] = useState(false)
  const [talking, setTalking] = useState(false) // the big window to talk out loud with the study buddy
  const showLookup = useLookupFab()
  const [flags, setFlags] = useState({ images: false, search: false }) // what the add form can do, asked when it opens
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

  const buddy = isMascot(user.settings.mascot) ? user.settings.mascot : 'pip'
  const lively = useBuddyWalk(user.settings, () => undefined).on && isMascot(user.settings.mascot) // the buddy waits on the button; off, a plain chat icon
  const name = buddyName()
  const act = (k: string, icon: string, label: string, run: () => void) => (
    <button type="button" className="ask-act" data-fab={k} onClick={() => (setOpen(null), run())}><i className={`ph ${icon}`} />{label}</button>
  )

  return (
    <>
      <div className="fab-stack" ref={stack} data-fab-stack>
        {open === 'chat' && (
          <div className="fab-pop card elev-lg" role="dialog" aria-label={t('fab.chatTitle')} data-fab-pop="chat">
            <div className="ask-head">
              <Mascot id={buddy} size={36} label="" />
              <strong style={{ fontSize: 16, flex: 1 }}>{t('ask.open', { name })}</strong>
              <button type="button" className="btn btn-ghost" aria-label={t('common.close')} onClick={() => setOpen(null)} style={{ minWidth: 40, minHeight: 40, padding: 0 }}><i className="ph ph-x" /></button>
            </div>
            <div className="ask-acts" role="group" aria-label={t('ask.actions')}>
              {act('talk', 'ph-microphone', t('fab.talk'), () => setTalking(true))}
              {showLookup && act('lookup', 'ph-magnifying-glass', t('fab.lookup'), () => setLooking(true))}
              {act('add', 'ph-plus', t('fab.add'), openAdd)}
              {act('feedback', 'ph-flag', t('fab.feedback'), () => setFeedback(true))}
            </div>
            <AssistantChat backend={backend} buddy={buddy} turns={turns} setTurns={setTurns} chatId={chatId} setChatId={setChatId} />
          </div>
        )}
        <button type="button" className="fab-ask" data-fab="chat" aria-expanded={open === 'chat'} aria-haspopup="dialog" onClick={() => setOpen((o) => (o === 'chat' ? null : 'chat'))}>
          <span className="fab-ask-face">{lively ? <span className="mascot-idle" style={{ display: 'grid' }}><Mascot id={buddy} size={32} label="" /></span> : <i className="ph ph-chat-circle-dots" />}</span>
          <span className="fab-ask-label">{t('ask.open', { name })}</span>
        </button>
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

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useNow } from '../ui/hooks'
import { config } from '../config'
import { speak, stopSpeaking } from '../audio/speech'
import { createPipecatSession, type VoiceSession, type VoiceStatus } from '../audio/voice'
import type { Backend } from '../backend'
import Mascot from '../profile/Mascot'
import type { MascotId } from '../profile/mascots'
import { talkMs } from './emmaMode'
import { NOTHING_SAID, isHerVoice, shouldInterrupt, type Said } from '../audio/echoGuard'
import { shortAgo } from '../news/highlight'
import { useI18n, type Key } from '../i18n'
import type { AssistantChatSummary } from '../types'

type Turn = { who: 'me' | 'ai'; text: string }

/** Ask about an English word, grammar, how to say something, or just chat.
 *  The parent keeps the conversation when the panel is closed. */
export default function AssistantChat({ backend, buddy, title, actions, turns, setTurns, chatId, setChatId }: { backend: Backend; buddy: MascotId; title: string; actions: ReactNode; turns: Turn[]; setTurns: (f: (t: Turn[]) => Turn[]) => void; chatId: string | null; setChatId: (id: string | null) => void }) {
  const now = useNow()
  const { t, locale } = useI18n()
  const [talking, setTalking] = useState(false) // her answer has just appeared
  const [showHistory, setShowHistory] = useState(false)
  const [history, setHistory] = useState<AssistantChatSummary[] | null>(null)
  const [draft, setDraft] = useState('')
  const [live, setLive] = useState('') // what the learner is saying right now (streamed, may still change)
  const [waiting, setWaiting] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const historyTrigger = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight }, [turns, waiting, live, showHistory])

  // Voice: the Pipecat bot only listens (mode 'stt'); what it heard goes through the same send() as typed text, so the
  // answer, the learner data and the saved history are unchanged. The answer is read aloud with the browser's voice.
  const [mic, setMic] = useState<VoiceStatus>('idle')
  const session = useRef<VoiceSession | null>(null)
  const listening = mic === 'connecting' || mic === 'live'
  const sendRef = useRef<(text?: string) => void>(() => undefined)
  // What she is saying, so her own voice coming back through the mic is dropped and the learner's words stop her.
  const said = useRef<Said>(NOTHING_SAID)
  const talkTimer = useRef(0)
  const voice = useRef<{ audio: HTMLAudioElement; url: string } | null>(null) // the hosted voice, while it plays
  const hostedVoice = useRef(true) // false once the server says it has none: the browser's voice is used from then on
  function stopVoice() {
    if (!voice.current) return
    voice.current.audio.pause()
    URL.revokeObjectURL(voice.current.url)
    voice.current = null
  }
  function interrupt() {
    stopSpeaking()
    stopVoice()
    said.current = { ...said.current, id: -1, speaking: false, endedAt: Date.now() } // id -1: a voice still on its way is not played
    window.clearTimeout(talkTimer.current)
    setTalking(false)
  }
  useEffect(() => () => { session.current?.disconnect(); stopSpeaking(); stopVoice(); window.clearTimeout(talkTimer.current) }, [])
  async function toggleMic() {
    if (session.current) { session.current.disconnect(); session.current = null; setMic('idle'); setLive(''); interrupt(); return }
    const s = createPipecatSession({
      onStatus: (st) => { setMic(st); if (st === 'error' || st === 'idle') { session.current = null; setLive('') } },
      // Partial text is shown live as it streams in; the final sentence replaces it and is sent. The mic stays open while she
      // speaks: her own voice is dropped, and the learner talking over her stops her at once.
      onUserText: (text, final) => {
        if (isHerVoice(said.current, text, Date.now())) return
        if (shouldInterrupt(said.current, text, Date.now())) interrupt()
        if (!final) return setLive(text)
        setLive('')
        if (text.trim()) sendRef.current(text)
      },
      onBotText: () => undefined,
      onSpeaking: () => undefined,
    })
    session.current = s
    await s.connect({ level: 'B1', uiLang: locale.startsWith('vi') ? 'vi' : 'en', mode: 'stt' })
  }

  /** Read her answer aloud. The hosted voice comes as audio played in an audio element, which the browser can cancel the echo of;
   *  without it (or when it fails) the browser's own voice reads it, and the echo guard in onUserText has to do the work. */
  async function readAloud(reply: string) {
    const id = Date.now()
    const done = () => { if (said.current.id === id) said.current = { ...said.current, speaking: false, endedAt: Date.now() } }
    said.current = { id, text: reply, speaking: true, endedAt: 0 }
    if (hostedVoice.current) {
      try {
        const blob = await backend.assistantSpeech(reply)
        if (said.current.id !== id) return // the learner talked over her meanwhile, or a newer answer started
        const url = URL.createObjectURL(blob)
        const audio = new Audio(url)
        const end = () => { if (voice.current?.audio === audio) stopVoice(); done() }
        audio.onended = end
        audio.onerror = end
        voice.current = { audio, url }
        await audio.play()
        return
      } catch (e) {
        if (String(e).includes('voice_not_set_up')) hostedVoice.current = false
        stopVoice()
        if (said.current.id !== id) return
      }
    }
    speak(reply, { onend: done })
  }

  async function send(override?: string) {
    const text = (override ?? draft).trim()
    // A sentence spoken while she is still answering is kept in the box instead of being lost.
    if (text && waiting && override !== undefined) return setDraft((d) => (d ? `${d} ${text}` : text))
    if (!text || waiting) return
    setDraft('')
    const soFar = [...turns, { who: 'me' as const, text }]
    setTurns(() => soFar)
    setWaiting(true)
    let reply: string
    try {
      const r = await backend.assistantReply(soFar, chatId)
      reply = r.reply
      setChatId(r.chat_id) // the exchange was saved in this conversation
    } catch {
      reply = t('asst.error')
    }
    setWaiting(false)
    setTurns((cur) => [...cur, { who: 'ai', text: reply }])
    setTalking(true)
    window.clearTimeout(talkTimer.current)
    talkTimer.current = window.setTimeout(() => setTalking(false), talkMs(reply))
    // While the mic is on, read the answer aloud (the mic stays open, see onUserText). The browser's English voice would
    // mangle Vietnamese, so a Vietnamese answer stays text.
    if (session.current && !/[ăâđêôơưàáạảãằắặẳẵầấậẩẫèéẹẻẽềếệểễìíịỉĩòóọỏõồốộổỗờớợởỡùúụủũừứựửữỳýỵỷỹ]/i.test(reply)) {
      void readAloud(reply)
    }
  }
  useEffect(() => { sendRef.current = send })

  const openHistory = () => {
    setShowHistory(true)
    setHistory(null)
    backend.assistantChats().then(setHistory, () => setHistory([]))
  }
  const closeHistory = () => {
    setShowHistory(false)
    requestAnimationFrame(() => historyTrigger.current?.focus({ preventScroll: true }))
  }
  async function resume(id: string) {
    try {
      const c = await backend.assistantChat(id)
      setTurns(() => c.messages.map((m) => ({ who: m.role === 'user' ? ('me' as const) : ('ai' as const), text: m.text })))
      setChatId(id)
      closeHistory()
    } catch {
      setHistory((h) => (h ?? []).filter((x) => x.id !== id)) // it is gone (deleted elsewhere)
    }
  }
  async function forget(id: string) {
    await backend.deleteAssistantChat(id).catch(() => undefined)
    setHistory((h) => (h ?? []).filter((x) => x.id !== id))
    if (id === chatId) {
      setTurns(() => [])
      setChatId(null)
    }
  }
  const fresh = () => {
    setTurns(() => [])
    setChatId(null)
    if (showHistory) closeHistory()
  }

  const header = (
    <header className="buddy-panel-head">
      <span className="buddy-panel-avatar" aria-hidden><Mascot id={buddy} size={36} moving={talking} label="" /></span>
      <h2 id="buddy-panel-title">{title}</h2>
      <div className="buddy-panel-actions">{actions}</div>
    </header>
  )

  if (showHistory) {
    return (
      <div className="buddy-conversation" data-assistant data-asst-history>
        {header}
        <div className="buddy-conversation-bar">
          <button autoFocus type="button" className="btn btn-ghost" data-asst-back onClick={closeHistory} style={{ padding: '2px 8px' }}><i className="ph ph-arrow-left" />{t('asst.back')}</button>
          <button type="button" className="btn btn-secondary" data-asst-new onClick={fresh} style={{ padding: '4px 10px' }}><i className="ph ph-plus" />{t('asst.new')}</button>
        </div>
        <div className="buddy-history-list">
          {history === null && <div className="card-meta">{t('common.loading')}</div>}
          {history?.length === 0 && <div data-asst-none className="card-meta">{t('asst.none')}</div>}
          {history?.map((c) => (
            <div key={c.id} data-asst-chat={c.id} data-current={c.id === chatId} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <button type="button" className="btn btn-ghost" data-asst-open onClick={() => resume(c.id)} style={{ flex: 1, minWidth: 0, justifyContent: 'flex-start', textAlign: 'left', padding: '6px 8px', boxShadow: c.id === chatId ? 'inset 0 0 0 1.5px var(--color-accent)' : undefined }}>
                <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, gap: 2 }}>
                  <span style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.title}</span>
                  <span className="card-meta" style={{ fontSize: 11 }}>{shortAgo(c.updated_at, now, locale)} · {t('asst.msgs', { n: c.messages })}</span>
                </span>
              </button>
              <button type="button" className="btn btn-ghost" data-asst-delete aria-label={t('asst.delete')} title={t('asst.delete')} onClick={() => forget(c.id)} style={{ padding: 6 }}><i className="ph ph-trash" /></button>
            </div>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="buddy-conversation" data-assistant>
      {header}
      <div className="buddy-conversation-bar">
        <button ref={historyTrigger} type="button" className="btn btn-ghost" data-asst-history-open onClick={openHistory} style={{ padding: '2px 8px', fontSize: 12 }}><i className="ph ph-clock-counter-clockwise" />{t('asst.history')}</button>
        {turns.length > 0 && <button type="button" className="btn btn-ghost" data-asst-new-chat onClick={fresh} style={{ padding: '2px 8px', fontSize: 12 }}><i className="ph ph-plus" />{t('asst.new')}</button>}
      </div>
      <div ref={box} className="buddy-messages" data-asst-msgs role="log" aria-label={t('fab.chatTitle')} tabIndex={0}>
        <div data-asst-turn="ai" className="buddy-message">{t('asst.hello', { name: t(`mascot.${buddy}.n` as Key).split(' ')[0] })}</div>
        {turns.map((m, i) => (
          <div key={i} data-asst-turn={m.who} className="buddy-message">{m.text}</div>
        ))}
        {live && <div data-asst-live className="buddy-message" aria-live="polite">{live}</div>}
        {waiting && <div data-asst-thinking className="buddy-message" aria-label={t('asst.thinking')}>…</div>}
      </div>
      <div className="buddy-composer">
        <input data-asst-input className="input" value={draft} maxLength={500} placeholder={t('asst.ph')} aria-label={t('asst.ph')} onChange={(ev) => setDraft(ev.target.value)} onKeyDown={(ev) => ev.code === 'Enter' && send()} />
        {config.botUrl && (
          <button type="button" className={`btn ${listening ? 'btn-primary' : 'btn-secondary'}`} data-asst-mic aria-pressed={listening} aria-label={t(listening ? 'asst.micStop' : 'asst.micStart')} title={mic === 'error' ? t('asst.micError') : t(listening ? 'asst.micStop' : 'asst.micStart')} onClick={toggleMic}>
            <i className={`ph ${mic === 'connecting' ? 'ph-circle-notch' : listening ? 'ph-stop' : 'ph-microphone'}`} />
          </button>
        )}
        <button type="button" className="btn btn-primary" data-asst-send disabled={waiting || !draft.trim()} aria-label={t('chat.send')} onClick={() => send()}><i className="ph ph-paper-plane-right" /></button>
      </div>
    </div>
  )
}

import { useEffect, useRef, useState } from 'react'
import type { Backend } from './backend'
import { GENERIC_REPLIES, checkGrammar } from './data'
import { useI18n } from './i18n'
import type { ChatMsg, Scenario, SessionResult } from './types'
import { createMockSession, createPipecatSession, type VoiceSession, type VoiceStatus } from './voice'

type Props = { backend: Backend; scenario: Scenario; level: string; pace: string; demo: boolean; fixOn: boolean; setFixOn: (v: boolean) => void; onEnd: (r: SessionResult) => void }

export default function Chat({ backend, scenario, level, pace, demo, fixOn, setFixOn, onEnd }: Props) {
  const { t, lang, scenario: localize } = useI18n()
  const shown = localize(scenario)
  const [messages, setMessages] = useState<ChatMsg[]>([{ who: 'ai', text: scenario.opener }])
  const [draft, setDraft] = useState('')
  const [interim, setInterim] = useState('')
  const [status, setStatus] = useState<VoiceStatus>('idle')
  const [detail, setDetail] = useState('')
  const [speaking, setSpeaking] = useState<'user' | 'bot' | null>(null)
  const [hintWord, setHintWord] = useState('')
  const [info, setInfo] = useState(false) // goal and words panel, shown from the header on phones
  const [ending, setEnding] = useState(false)
  const [endError, setEndError] = useState('')
  const session = useRef<VoiceSession | null>(null)
  const sessionId = useRef<Promise<string> | null>(null)
  const turn = useRef(0)
  const startedAt = useRef(Date.now())
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current && (box.current.scrollTop = box.current.scrollHeight) }, [messages, interim])
  useEffect(() => () => session.current?.disconnect(), [])
  // Register the session with the server as soon as the chat opens.
  useEffect(() => {
    sessionId.current = backend.startSession(scenario.id).then((s) => s.id)
    sessionId.current.catch(() => undefined) // surfaced when ending
  }, [backend, scenario.id])

  const used = messages.filter((m) => m.who === 'me').map((m) => m.text.toLowerCase()).join(' ')
  const live = status === 'live' || status === 'connecting'

  function sendText() {
    const text = draft.trim()
    if (!text) return
    setDraft('')
    setHintWord('')
    setMessages((m) => [...m, { who: 'me', text, fix: checkGrammar(text, lang) }])
    const replies = scenario.replies ?? GENERIC_REPLIES
    const reply = replies[Math.min(turn.current++, replies.length - 1)]
    setTimeout(() => setMessages((m) => [...m, { who: 'ai', text: reply }]), 900)
  }

  async function toggleMic() {
    if (live) {
      session.current?.disconnect()
      session.current = null
      return
    }
    setDetail('')
    const handlers = {
      onStatus: (s: VoiceStatus, d?: string) => (setStatus(s), d && setDetail(d)),
      onUserText: (text: string, final: boolean) => {
        if (!final) return setInterim(text)
        setInterim('')
        setMessages((m) => [...m, { who: 'me', text, fix: checkGrammar(text, lang) }])
      },
      onBotText: (text: string) => setMessages((m) => [...m, { who: 'ai', text }]),
      onSpeaking: setSpeaking,
    }
    session.current = (demo ? createMockSession : createPipecatSession)(handlers)
    await session.current.connect({ level, scenario, uiLang: lang, pace })
  }

  async function end() {
    session.current?.disconnect()
    setEnding(true)
    setEndError('')
    try {
      const id = await sessionId.current!
      onEnd(await backend.completeSession(id, messages, (Date.now() - startedAt.current) / 1000))
    } catch (e) {
      setEndError(t('chat.saveError', { msg: (e as Error).message }))
      setEnding(false)
    }
  }

  const statusText =
    endError ||
    (status === 'error' ? detail : status === 'connecting' ? t('chat.connecting') : ending ? t('chat.analysing') : speaking === 'user' ? t('chat.listening') : speaking === 'bot' ? t('chat.speaking') : t('chat.idle', { level: scenario.level }))
  const bad = !!endError || status === 'error'

  return (
    <div className="chatgrid">
      <div className="elev-sm chatmain">
        <div className="chathead">
          <div className="avatar">E</div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 14, fontWeight: 500 }}>{shown.title}</div>
            <div style={{ fontSize: 12, color: bad ? 'var(--color-danger)' : 'var(--color-accent-400)' }}>{statusText}</div>
          </div>
          <button className="btn btn-ghost only-mobile" aria-label={t('chat.info')} aria-expanded={info} onClick={() => setInfo(!info)} style={{ padding: 8 }}><i className={`ph ${info ? 'ph-x' : 'ph-info'}`} style={{ fontSize: 22 }} /></button>
          <button className="btn btn-secondary" disabled={ending} onClick={end}>{ending ? t('chat.saving') : t('chat.end')}</button>
        </div>
        <div ref={box} className="msgs">
          {messages.map((m, i) => (
            <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: m.who === 'me' ? 'flex-end' : 'flex-start' }}>
              <div className="bubble" style={{ background: m.who === 'me' ? 'var(--color-accent-800)' : 'var(--color-neutral-800)' }}>{m.text}</div>
              {m.fix && fixOn && (
                <div className="fixbox">
                  <span style={{ color: 'var(--color-neutral-500)', textDecoration: 'line-through' }}>{m.fix.wrong}</span> <i className="ph ph-arrow-right" style={{ color: 'var(--color-accent)' }} />{' '}
                  <b style={{ fontWeight: 500, color: 'var(--color-accent-300)' }}>{m.fix.right}</b>
                  <div style={{ color: 'var(--color-neutral-400)', fontSize: 12 }}>{m.fix.why}</div>
                </div>
              )}
            </div>
          ))}
          {interim && <div style={{ alignSelf: 'flex-end' }} className="bubble"><span style={{ opacity: 0.6 }}>{interim}</span></div>}
        </div>
        <div className="composer">
          <button onClick={toggleMic} aria-label={t('chat.mic')} className={`micbtn ${live ? 'on' : ''}`}>
            <i className={`ph ${live ? 'ph-stop' : 'ph-microphone'}`} />
          </button>
          <input
            className="input"
            style={{ flex: 1, minHeight: 40 }}
            value={draft}
            disabled={!demo || live}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && sendText()}
            placeholder={!demo ? t('chat.voiceOnly') : live ? t('chat.listeningPh') : t('chat.typePh')}
          />
          <button className="btn btn-primary" style={{ minHeight: 40 }} disabled={!demo || live} onClick={sendText}>
            {t('chat.send')} <i className="ph ph-paper-plane-right" />
          </button>
        </div>
      </div>
      <div className={`chatside${info ? ' open' : ''}`} style={{ display: 'flex', flexDirection: 'column', gap: 12, overflow: 'auto' }}>
        <div className="card elev-sm"><div className="card-kicker">{t('chat.goal')}</div><div style={{ fontSize: 14, lineHeight: 1.5 }}>{shown.goal}</div></div>
        <div className="card elev-sm" style={{ gap: 10 }}>
          <div className="card-kicker">{t('chat.targetWords')}</div>
          {scenario.targets.map((w) => {
            const d = used.includes(w.toLowerCase())
            return (
              <div key={w} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: d ? 'var(--color-text)' : 'var(--color-neutral-400)' }}>
                <i className={`ph ${d ? 'ph-check-circle' : 'ph-circle'}`} style={{ color: d ? 'var(--color-accent)' : 'var(--color-neutral-600)' }} />
                {w}
              </div>
            )
          })}
        </div>
        <div className="card elev-sm" style={{ gap: 10 }}>
          <div className="card-kicker">{t('chat.liveCorr')}</div>
          <button className="togglerow" onClick={() => setFixOn(!fixOn)}>
            {fixOn ? t('chat.showCorr') : t('chat.hideCorr')}
            <span className="switch" style={{ background: fixOn ? 'var(--color-accent)' : 'var(--color-neutral-700)' }}>
              <span style={{ left: fixOn ? 17 : 3 }} />
            </span>
          </button>
          <button className="btn btn-secondary" onClick={() => setHintWord(scenario.targets[0])}>
            <i className="ph ph-lightbulb" />{t('chat.hintBtn')}
          </button>
          <div style={{ fontSize: 13, color: 'var(--color-accent-300)', lineHeight: 1.4 }}>{hintWord && t('chat.hint', { word: hintWord })}</div>
        </div>
      </div>
    </div>
  )
}

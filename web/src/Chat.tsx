import { useEffect, useRef, useState } from 'react'
import Emma, { EmmaFace, useLook } from './Emma'
import { emmaMode, newTargetHits, talkMs, type EmmaMode } from './emmaMode'
import type { Backend } from './backend'
import { scriptedReply } from './chatReply'
import { checkGrammar } from './data'
import { attachFix, englishOf, needsRefresh, streamTurn, textOf } from './englishTutor'
import { useI18n } from './i18n'
import Logo from './Logo'
import { speak, stopSpeaking } from './speech'
import type { ChatMsg, EnglishTutorConn, Fix, Scenario, Segment, SessionResult } from './types'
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
  const [thinking, setThinking] = useState(false) // waiting for the teacher's reply
  const [readAloud, setReadAloud] = useState(() => { try { return localStorage.getItem('talkwise.readAloud') !== 'off' } catch { return true } })
  const [endError, setEndError] = useState('')
  const [focused, setFocused] = useState(false) // the learner is about to type: Emma leans in
  const [flash, setFlash] = useState<EmmaMode | null>(null) // a moment Emma reacts to (celebrates, corrects)
  const [replyTalking, setReplyTalking] = useState(false) // Emma's reply is being read out
  const [hover, setHover] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
  const look = useLook(stage)
  const timers = useRef<number[]>([])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  const session = useRef<VoiceSession | null>(null)
  const sessionId = useRef<Promise<string> | null>(null)
  // The AI teacher service holds this chat (TEACHER_ENGINE=english_tutor on the server): the teacher's lines stream from it.
  const [tutor, setTutor] = useState<EnglishTutorConn | null>(null)
  const tutorConn = useRef<EnglishTutorConn | null>(null)
  const tutorAbort = useRef<AbortController | null>(null)
  const [streaming, setStreaming] = useState(false) // a teacher turn is still coming in: the next line waits for it
  const convo = useRef<ChatMsg[]>([])
  const startedAt = useRef(Date.now())
  const box = useRef<HTMLDivElement>(null)
  convo.current = messages
  useEffect(() => { box.current && (box.current.scrollTop = box.current.scrollHeight) }, [messages, interim, thinking])
  useEffect(() => () => (session.current?.disconnect(), stopSpeaking(), tutorAbort.current?.abort()), [])
  // Register the session with the server as soon as the chat opens; with the AI teacher service, the teacher opens the scenario.
  useEffect(() => {
    let gone = false
    const opened = backend.startSession(scenario.id)
    sessionId.current = opened.then((s) => s.id)
    sessionId.current.catch(() => undefined) // surfaced when ending
    opened
      .then((s) => {
        if (gone || !s.english_tutor) return
        tutorConn.current = s.english_tutor
        setTutor(s.english_tutor)
        void tutorTurn(s.id, null)
      })
      .catch(() => undefined)
    return () => { gone = true }
  }, [backend, scenario.id])

  const used = messages.filter((m) => m.who === 'me').map((m) => m.text.toLowerCase()).join(' ')
  const live = status === 'live' || status === 'connecting'
  const typing = demo || tutor !== null // typed chat: the demo, or the AI teacher service (otherwise the practice is spoken)
  const mode = emmaMode({ flash, talking: replyTalking || speaking === 'bot', thinking, listening: speaking === 'user' || (focused && !live) })

  /** Emma reacts to what the learner just said: she celebrates a target word and helps with a mistake. */
  function react(said: string, fix: unknown) {
    const already = scenario.targets.filter((w) => used.includes(w.toLowerCase()))
    const kind: EmmaMode | null = fix && fixOn ? 'correcting' : newTargetHits(scenario.targets, said, already).length ? 'happy' : null
    if (!kind) return
    setFlash(kind)
    timers.current.push(window.setTimeout(() => setFlash(null), 1300))
  }

  /** The teacher's next line for what the learner just said: from the server (the language model when it is set up, the scripted
   *  teacher when not), or the scripted one here when the server cannot be reached. */
  async function teacher(learnerText: string): Promise<string> {
    const so_far = convo.current.at(-1)?.who === 'me' && convo.current.at(-1)?.text === learnerText ? convo.current : [...convo.current, { who: 'me' as const, text: learnerText }]
    try {
      const id = await sessionId.current!
      return (await backend.teacherReply(id, scenario, so_far)).reply
    } catch {
      return scriptedReply(scenario, so_far)
    }
  }

  /** One turn of the AI teacher service: the teacher's line streams into a new bubble piece by piece. `text` null: the teacher
   *  opens the scenario (in place of the fixed opener). When nothing comes back, the scripted teacher keeps the talk going. */
  async function tutorTurn(id: string, text: string | null): Promise<{ english: string; fix: Fix | null }> {
    const parts: Segment[] = []
    let fix: Fix | null = null
    const show = () => setMessages((m) => [...m.slice(0, -1), { who: 'ai', text: textOf(parts), parts: parts.slice() }])
    setMessages((m) => (text === null ? [{ who: 'ai', text: '', parts: [] }] : [...m, { who: 'ai', text: '', parts: [] }]))
    setThinking(true)
    setStreaming(true)
    const abort = (tutorAbort.current = new AbortController())
    let failed: string | null
    try {
      let conn = tutorConn.current!
      if (needsRefresh(conn)) conn = tutorConn.current = await backend.tutorToken(id)
      const handlers = {
        onSegment: (s: Segment) => (parts.push(s), setThinking(false), show()),
        onMistake: (f: Fix) => ((fix = f), setMessages((m) => attachFix(m, f))),
      }
      failed = (await streamTurn(conn, id, text, crypto.randomUUID(), handlers, abort.signal)).failed
    } catch (e) {
      if (abort.signal.aborted) return { english: '', fix: null } // the chat was closed
      failed = (e as Error).message
    }
    setThinking(false)
    setStreaming(false)
    if (failed && !parts.length) {
      parts.push({ lang: 'en', text: text === null ? scenario.opener : scriptedReply(scenario, convo.current.filter((m) => m.text)) })
      show()
    }
    return { english: englishOf(parts), fix }
  }

  /** Read the teacher's line aloud, or just move Emma's mouth for as long as reading it would take. */
  function sayReply(reply: string) {
    if (!reply) return
    if (readAloud) speak(reply, { onstart: () => setReplyTalking(true), onend: () => setReplyTalking(false) })
    else (setReplyTalking(true), timers.current.push(window.setTimeout(() => setReplyTalking(false), talkMs(reply))))
  }

  async function sendText() {
    const text = draft.trim()
    if (!text || thinking || streaming) return
    setDraft('')
    setHintWord('')
    if (tutorConn.current) {
      // the AI teacher corrects in its own words (and may note the mistake): no guess from the page
      setMessages((m) => [...m, { who: 'me', text }])
      const { english, fix } = await tutorTurn(await sessionId.current!, text)
      react(text, fix)
      sayReply(english)
      return
    }
    const fix = checkGrammar(text, lang)
    setMessages((m) => [...m, { who: 'me', text, fix }])
    setThinking(true)
    const reply = await teacher(text)
    setThinking(false)
    setMessages((m) => [...m, { who: 'ai', text: reply }])
    react(text, fix)
    sayReply(reply)
  }

  function toggleReadAloud() {
    const next = !readAloud
    setReadAloud(next)
    if (!next) stopSpeaking()
    try { localStorage.setItem('talkwise.readAloud', next ? 'on' : 'off') } catch { /* not remembered */ }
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
        const fix = checkGrammar(text, lang)
        react(text, fix)
        setMessages((m) => [...m, { who: 'me', text, fix }])
      },
      onBotText: (text: string) => setMessages((m) => [...m, { who: 'ai', text }]),
      onSpeaking: setSpeaking,
    }
    session.current = (demo ? createMockSession(handlers, teacher) : createPipecatSession(handlers))
    await session.current.connect({ level, scenario, uiLang: lang, pace })
  }

  async function end() {
    session.current?.disconnect()
    setEnding(true)
    setEndError('')
    try {
      const id = await sessionId.current!
      // a bubble the teacher never filled has no text: not sent (with the AI teacher service the server scores its own copy anyway)
      onEnd(await backend.completeSession(id, messages.filter((m) => m.text), (Date.now() - startedAt.current) / 1000))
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
          <EmmaFace mode={mode} />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 14, fontWeight: 500 }}>{shown.title}</div>
            <div style={{ fontSize: 12, color: bad ? 'var(--color-danger)' : 'var(--color-accent-400)', display: 'flex', alignItems: 'center', gap: 6 }}>{live && <Logo size={16} animate={speaking !== null} />}{statusText}</div>
          </div>
          <button className="btn btn-ghost" data-read-aloud aria-pressed={readAloud} aria-label={t(readAloud ? 'chat.readOn' : 'chat.readOff')} title={t(readAloud ? 'chat.readOn' : 'chat.readOff')} onClick={toggleReadAloud} style={{ padding: 8 }}><i className={`ph ${readAloud ? 'ph-speaker-high' : 'ph-speaker-slash'}`} style={{ fontSize: 22 }} /></button>
          <button className="btn btn-ghost only-mobile" aria-label={t('chat.info')} aria-expanded={info} onClick={() => setInfo(!info)} style={{ padding: 8 }}><i className={`ph ${info ? 'ph-x' : 'ph-info'}`} style={{ fontSize: 22 }} /></button>
          <button className="btn btn-secondary" disabled={ending} onClick={end}>{ending ? t('chat.saving') : t('chat.end')}</button>
        </div>
        <div ref={box} className="msgs">
          {messages.map((m, i) => (
            <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: m.who === 'me' ? 'flex-end' : 'flex-start' }}>
              {(m.text || !m.parts) && (
                <div className="bubble" style={{ background: m.who === 'me' ? 'var(--color-accent-800)' : 'var(--color-neutral-800)' }}>
                  {m.parts?.length
                    ? m.parts.map((p, j) => (
                        <span key={j} lang={p.lang} data-seg={p.lang} style={p.lang === 'vi' ? { fontStyle: 'italic', color: 'var(--color-neutral-300)' } : undefined}>
                          {j > 0 && ' '}
                          {p.text}
                        </span>
                      ))
                    : m.text}
                </div>
              )}
              {m.fix && fixOn && (
                <div className="fixbox">
                  <span style={{ color: 'var(--color-neutral-500)', textDecoration: 'line-through' }}>{m.fix.wrong}</span> <i className="ph ph-arrow-right" style={{ color: 'var(--color-accent)' }} />{' '}
                  <b style={{ fontWeight: 500, color: 'var(--color-accent-300)' }}>{m.fix.right}</b>
                  <div style={{ color: 'var(--color-neutral-400)', fontSize: 12 }}>{m.fix.why}</div>
                </div>
              )}
            </div>
          ))}
          {thinking && <div data-thinking className="bubble" style={{ background: 'var(--color-neutral-800)', alignSelf: 'flex-start' }} aria-label={t('chat.thinking')}>…</div>}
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
            disabled={!typing || live}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={(e) => e.key === 'Enter' && sendText()}
            placeholder={!typing ? t('chat.voiceOnly') : live ? t('chat.listeningPh') : t('chat.typePh')}
          />
          <button className="btn btn-primary" style={{ minHeight: 40 }} disabled={!typing || live || thinking || streaming} onClick={sendText}>
            {t('chat.send')} <i className="ph ph-paper-plane-right" />
          </button>
        </div>
      </div>
      <div className={`chatside${info ? ' open' : ''}`} style={{ display: 'flex', flexDirection: 'column', gap: 12, overflow: 'auto' }}>
        <div ref={stage} className="card elev-sm" data-emma-stage style={{ alignItems: 'center', cursor: 'pointer', background: 'var(--color-accent-2-100)', padding: '18px 12px 10px' }} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} onClick={() => { setFlash('happy'); timers.current.push(window.setTimeout(() => setFlash(null), 900)); setHintWord(scenario.targets.find((w) => !used.includes(w.toLowerCase())) ?? scenario.targets[0]) }} title={t('chat.emmaTip')}>
          <Emma mode={mode} size={150} hover={hover} look={look} />
        </div>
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

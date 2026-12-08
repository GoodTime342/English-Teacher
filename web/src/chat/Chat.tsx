import { useEffect, useRef, useState } from 'react'
import Emma, { EmmaFace } from './Emma'
import { useLook } from './useLook'
import { emmaMode, newTargetHits, talkMs, type EmmaMode } from './emmaMode'
import type { Backend } from '../backend'
import { scriptedReply } from './chatReply'
import { checkGrammar } from '../data'
import { attachFix, englishOf, needsRefresh, streamTurn, textOf } from './englishTutor'
import { useI18n } from '../i18n'
import Logo from '../ui/Logo'
import TeacherPicker from './TeacherPicker'
import { speak, speakFrom, stopSpeaking } from '../audio/speech'
import type { AgeBand, ChatMsg, EnglishTutorConn, Fix, Scenario, Segment, SessionResult, Teacher } from '../types'
import { createMockSession, createPipecatSession, type VoiceSession, type VoiceStatus } from '../audio/voice'

type Props = {
  backend: Backend; scenario: Scenario; level: string; pace: string; demo: boolean; fixOn: boolean; setFixOn: (v: boolean) => void; onEnd: (r: SessionResult) => void
  /** The learner's age group (asked in the teacher picker when unknown) and the teacher they picked last time. */
  ageBand?: AgeBand | null; lastTeacher?: string | null; onAgeBand: (band: AgeBand) => void
}

export default function Chat({ backend, scenario, level, pace, demo, fixOn, setFixOn, onEnd, ageBand, lastTeacher, onAgeBand }: Props) {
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
  const [playing, setPlaying] = useState<number | null>(null) // the message being read aloud (its speaker button was pressed)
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
  // Teachers to pick from (none: the legacy teacher, or offline). The picker opens before the chat ('start') and from the header ('switch').
  const [teachers, setTeachers] = useState<Teacher[]>([])
  const [picker, setPicker] = useState<'start' | 'switch' | null>(null)
  const [teacherId, setTeacherId] = useState<string | null>(null)
  const switchTo = useRef<string | null>(null) // the teacher picked during the chat: sent with the next line, who then greets and answers
  const speaker = useRef<string | null>(null) // the teacher saying the lines now (teacherId, without waiting for a render): marks their messages
  const [switchNote, setSwitchNote] = useState('')
  const [opened, setOpened] = useState(false) // the session exists on the server (after the teacher is picked)
  const convo = useRef<ChatMsg[]>([])
  const startedAt = useRef(Date.now())
  const box = useRef<HTMLDivElement>(null)
  convo.current = messages
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight }, [messages, interim, thinking])
  useEffect(() => () => (session.current?.disconnect(), stopSpeaking(), tutorAbort.current?.abort()), [])
  const gone = useRef(false)
  useEffect(() => {
    gone.current = false // reset on mount: React's strict mode mounts twice
    return () => { gone.current = true }
  }, [])
  /** Register the session with the server; with the AI teacher service, the teacher opens the scenario. */
  function openSession(personaId?: string) {
    const started = backend.startSession(scenario.id, personaId)
    sessionId.current = started.then((s) => s.id)
    sessionId.current.catch(() => undefined) // surfaced when ending
    setOpened(true)
    started
      .then((s) => {
        if (gone.current || !s.english_tutor) return
        tutorConn.current = s.english_tutor
        setTutor(s.english_tutor)
        void tutorTurn(s.id, null)
      })
      .catch(() => undefined)
  }
  // When there are teachers to pick from, the learner picks one first; otherwise the chat opens straight away.
  useEffect(() => {
    let cancelled = false
    backend
      .teachers()
      .catch(() => [] as Teacher[])
      .then((list) => {
        if (cancelled) return
        if (list.length) {
          setTeachers(list)
          setPicker('start')
        } else openSession()
      })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per chat (the chat is keyed by scenario)
  }, [backend, scenario.id])

  /** The learner picked a teacher: open the chat with them, or have them take over from the next line. */
  function pickTeacher(id: string) {
    const first = picker === 'start'
    setPicker(null)
    if (first) {
      setTeacherId(id)
      speaker.current = id
      openSession(id)
    } else if (id !== teacherId) {
      switchTo.current = id
      setSwitchNote(t('chat.switchNext', { name: teachers.find((x) => x.id === id)?.name ?? id }))
    }
  }
  const teacherName = teachers.find((x) => x.id === teacherId)?.name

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
    const persona = text === null ? undefined : switchTo.current ?? undefined
    const by = persona ?? speaker.current ?? undefined // a teacher taking over says this line
    const show = () => setMessages((m) => [...m.slice(0, -1), { who: 'ai', text: textOf(parts), parts: parts.slice(), by }])
    setMessages((m) => (text === null ? [{ who: 'ai', text: '', parts: [], by }] : [...m, { who: 'ai', text: '', parts: [], by }]))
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
      failed = (await streamTurn(conn, id, text, crypto.randomUUID(), handlers, abort.signal, persona)).failed
      if (persona && !failed) {
        setTeacherId(persona)
        speaker.current = persona
        switchTo.current = null
        setSwitchNote('')
      }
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

  /** A new line from the teacher: Emma's mouth moves for as long as saying it would take. Nothing is read aloud until the learner
   *  presses the speaker after the message (listen). */
  function sayReply(reply: string) {
    if (!reply) return
    setReplyTalking(true)
    timers.current.push(window.setTimeout(() => setReplyTalking(false), talkMs(reply)))
  }

  /** The English of a message read aloud: in the teacher's voice by the voice-cloning service when they have one, else (or when it
   *  fails) by the browser's English voice. Pressing the speaker of the message being read stops it. */
  function listen(i: number) {
    if (playing === i) return void (stopSpeaking(), setPlaying(null), setReplyTalking(false))
    const m = messages[i]
    const english = m.parts ? englishOf(m.parts) : m.text
    if (!english) return
    const cb = { onstart: () => setReplyTalking(true), onend: () => (setReplyTalking(false), setPlaying((p) => (p === i ? null : p))) }
    setPlaying(i)
    const who = teachers.find((x) => x.id === m.by)
    if (who?.has_voice) speakFrom(() => backend.teacherSpeech(who.id, english), english, cb)
    else speak(english, cb)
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
    switchNote ||
    (status === 'error' ? detail : status === 'connecting' ? t('chat.connecting') : ending ? t('chat.analysing') : speaking === 'user' ? t('chat.listening') : speaking === 'bot' ? t('chat.speaking') : t('chat.idle', { level: scenario.level }))
  const bad = !!endError || status === 'error'

  return (
    <div className="chatgrid">
      {picker && (
        <TeacherPicker
          teachers={teachers}
          current={picker === 'start' ? lastTeacher : switchTo.current ?? teacherId}
          purpose={picker}
          ageBand={ageBand}
          onAgeBand={onAgeBand}
          onPick={pickTeacher}
          onClose={() => (picker === 'start' ? pickTeacher(teachers.find((x) => x.id === lastTeacher)?.id ?? teachers[0].id) : setPicker(null))}
        />
      )}
      <div className="elev-sm chatmain">
        <div className="chathead">
          <EmmaFace mode={mode} />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 14, fontWeight: 500 }}>{shown.title}{tutor && teacherName && <span style={{ fontWeight: 400, color: 'var(--color-neutral-400)' }}> · {t('chat.withTeacher', { name: teacherName })}</span>}</div>
            <div style={{ fontSize: 12, color: bad ? 'var(--color-danger)' : 'var(--color-accent-400)', display: 'flex', alignItems: 'center', gap: 6 }}>{live && <Logo size={16} animate={speaking !== null} />}{statusText}</div>
          </div>
          <button className="btn btn-ghost only-mobile" aria-label={t('chat.info')} aria-expanded={info} onClick={() => setInfo(!info)} style={{ padding: 8 }}><i className={`ph ${info ? 'ph-x' : 'ph-info'}`} style={{ fontSize: 22 }} /></button>
          {tutor && teachers.length > 1 && (
            <button className="btn btn-ghost" data-change-teacher onClick={() => setPicker('switch')} disabled={streaming} title={t('chat.changeTeacher')} aria-label={t('chat.changeTeacher')} style={{ padding: 8 }}><i className="ph ph-users-three" style={{ fontSize: 22 }} /></button>
          )}
          <button className="btn btn-secondary" disabled={ending || !opened} onClick={end}>{ending ? t('chat.saving') : t('chat.end')}</button>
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
                  {m.who === 'ai' && !(i === messages.length - 1 && streaming) && (m.parts ? englishOf(m.parts) : m.text) && (
                    <button type="button" data-listen className="btn btn-ghost" onClick={() => listen(i)} aria-pressed={playing === i} aria-label={t(playing === i ? 'chat.stopListen' : 'chat.listen')} title={t(playing === i ? 'chat.stopListen' : 'chat.listen')} style={{ padding: '0 4px', marginLeft: 6, minHeight: 0, verticalAlign: 'middle' }}>
                      <i className={`ph ${playing === i ? 'ph-stop-circle' : 'ph-speaker-high'}`} style={{ fontSize: 16 }} />
                    </button>
                  )}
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

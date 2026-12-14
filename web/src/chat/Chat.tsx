import { useEffect, useRef, useState } from 'react'
import Emma from './Emma'
import { useLook } from './useLook'
import { emmaMode, newTargetHits, talkMs, type EmmaMode } from './emmaMode'
import type { Backend } from '../backend'
import { scriptedReply } from './chatReply'
import { checkGrammar } from '../data'
import { attachFix, englishOf, needsRefresh, streamTurn, textOf, toFix } from './englishTutor'
import { useI18n } from '../i18n'
import Logo from '../ui/Logo'
import TeacherPicker from './TeacherPicker'
import { speak, speakFrom, stopSpeaking } from '../audio/speech'
import type { AgeBand, ChatMsg, EnglishTutorConn, Fix, Scenario, Segment, SessionRecord, SessionResult, Teacher } from '../types'
import Modal from '../ui/Modal'
import { PastSessionsModal } from './PastSessions'
import { createMockSession, createPipecatSession, type BotMistake, type VoiceHandlers, type VoiceSession, type VoiceStatus } from '../audio/voice'

type Props = {
  backend: Backend; scenario: Scenario; level: string; pace: string; demo: boolean; fixOn: boolean; setFixOn: (v: boolean) => void; onEnd: (r: SessionResult) => void
  /** The learner's age group (asked in the teacher picker when unknown) and the teacher they picked last time. */
  ageBand?: AgeBand | null; lastTeacher?: string | null; onAgeBand: (band: AgeBand) => void
}

/** A practice chat. It carries on the learner's unfinished chat of the scenario when there is one; "Start over" sets that aside and
 *  opens a new round (a fresh component, so nothing of the old one is left). */
export default function Chat(props: Props) {
  const [round, setRound] = useState(0)
  return <ChatRound key={round} {...props} fresh={round > 0} onRestart={() => setRound((r) => r + 1)} />
}

const DRAFT_PAUSE_MS = 800 // the chat so far is kept this long after the last change (a burst of lines is saved once)

function ChatRound({ backend, scenario, level, pace, demo, fixOn, setFixOn, onEnd, ageBand, lastTeacher, onAgeBand, fresh, onRestart }: Props & { fresh: boolean; onRestart: () => void }) {
  const { t, lang, scenario: localize } = useI18n()
  const shown = localize(scenario)
  const [messages, setMessages] = useState<ChatMsg[]>([{ who: 'ai', text: scenario.opener }])
  const [draft, setDraft] = useState('')
  const [interim, setInterim] = useState('')
  const [status, setStatus] = useState<VoiceStatus>('idle')
  const [detail, setDetail] = useState('')
  const [speaking, setSpeaking] = useState<'user' | 'bot' | null>(null)
  const [talking, setTalking] = useState(false) // a voice chat with the AI teacher service: the learner is saying a line (push-to-talk)
  const [micLocked, setMicLocked] = useState(false) // ... and the teacher is speaking: wait before talking
  const botLine = useRef(false) // the teacher's spoken line is still coming in: the next pieces join its bubble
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
  const stage = useRef<HTMLButtonElement>(null)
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
  const [past, setPast] = useState(false) // the scenario's past sessions are showing
  const [restart, setRestart] = useState<'ask' | 'busy' | null>(null) // "Start over": asking to confirm, then setting the chat aside
  const resumedLines = useRef<number | null>(null) // carrying on an unfinished chat: how many lines it had (the note shows until the next one)
  const closing = useRef(false) // ending or starting over: the chat so far is no longer kept
  const draftTimer = useRef<number | undefined>(undefined)
  const saveNow = useRef<(() => void) | null>(null)
  const convo = useRef<ChatMsg[]>([])
  const startedAt = useRef(Date.now())
  const box = useRef<HTMLDivElement>(null)
  convo.current = messages
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight }, [messages, interim, thinking])
  useEffect(() => () => (session.current?.disconnect(), stopSpeaking(), tutorAbort.current?.abort()), [])
  // The chat so far is kept on the server a moment after each change, so leaving the page loses nothing. English Tutor keeps its own
  // lines: then only the time is sent. A change still waiting is sent when the page leaves the chat.
  useEffect(() => {
    if (!opened || closing.current || backend.offline) return
    const lines = tutorConn.current ? [] : messages.filter((m) => m.text)
    const save = () => {
      saveNow.current = null
      const id = sessionId.current
      if (!id || closing.current) return
      void id.then((sid) => backend.saveDraft(sid, lines, (Date.now() - startedAt.current) / 1000)).catch(() => undefined)
    }
    saveNow.current = save
    clearTimeout(draftTimer.current)
    draftTimer.current = window.setTimeout(save, DRAFT_PAUSE_MS)
  }, [messages, opened, backend])
  useEffect(() => () => (clearTimeout(draftTimer.current), saveNow.current?.()), [])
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
  /** Carry on the learner's unfinished chat: its lines, its teacher, its time so far, and English Tutor's connection when it holds it. */
  function pickUp(prev: SessionRecord) {
    const lines: ChatMsg[] = prev.messages.map((m) => ({ who: m.role === 'user' ? 'me' : 'ai', text: m.text, fix: m.fix ?? undefined, by: m.by ?? undefined }))
    sessionId.current = Promise.resolve(prev.id)
    startedAt.current = Date.now() - prev.seconds * 1000
    if (prev.persona_id) {
      setTeacherId(prev.persona_id)
      speaker.current = prev.persona_id
    }
    setOpened(true)
    if (lines.length) {
      setMessages(lines)
      resumedLines.current = lines.length
    }
    if (prev.english_tutor) {
      tutorConn.current = prev.english_tutor
      setTutor(prev.english_tutor)
      if (!lines.length) void tutorTurn(prev.id, null) // nothing was said yet: the teacher opens the scenario
    }
  }

  // An unfinished chat of this scenario is carried on. Otherwise, when there are teachers to pick from, the learner picks one first;
  // with none the chat opens straight away.
  useEffect(() => {
    let cancelled = false
    const prev = fresh ? Promise.resolve(null) : backend.activeSession(scenario.id).catch(() => null)
    Promise.all([backend.teachers().catch(() => [] as Teacher[]), prev]).then(([list, unfinished]) => {
      if (cancelled) return
      if (list.length) setTeachers(list)
      if (unfinished) pickUp(unfinished)
      else if (list.length) setPicker('start')
      else openSession()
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
  const voiceChat = !demo && tutor !== null // ... which the voice bot can also speak (the mic button starts it)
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
    if (tutorConn.current && !demo) return startTutorVoice()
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

  /** A spoken chat with the AI teacher service: the voice bot joins this chat's session and speaks in the teacher's voice. The learner
   *  presses the talk button (or Space) to start a line and again to send it; the teacher's line comes back in pieces, shown as spoken. */
  async function startTutorVoice() {
    stopSpeaking()
    setTalking(false)
    setMicLocked(false)
    botLine.current = false
    const handlers: VoiceHandlers = {
      onStatus: (s, d) => {
        setStatus(s)
        if (d) setDetail(d)
        if (s !== 'live') {
          setTalking(false)
          setThinking(false)
        }
      },
      onUserText: (text, final) => {
        if (!final) return setInterim(text)
        setInterim('')
        if (!text.trim()) return
        botLine.current = false // the teacher's next pieces answer this line
        setMessages((m) => [...m, { who: 'me', text }])
        setThinking(true)
        react(text, null)
      },
      onBotText: () => {}, // the pieces arrive as segments
      onSegment: (s) => {
        setThinking(false)
        const by = speaker.current ?? undefined
        if (!botLine.current) {
          botLine.current = true
          setMessages((m) => [...m, { who: 'ai', text: s.text, parts: [s], by }])
          return
        }
        setMessages((m) => {
          const last = m.at(-1)
          if (!last || last.who !== 'ai') return [...m, { who: 'ai', text: s.text, parts: [s], by }]
          const parts = [...(last.parts ?? []), s]
          return [...m.slice(0, -1), { ...last, parts, text: textOf(parts) }]
        })
      },
      onMistake: (b: BotMistake) => {
        const fix = toFix({ original: b.original, corrected: b.corrected, explanation_vi: b.explanation })
        setMessages((m) => attachFix(m, fix))
        if (fixOn) {
          setFlash('correcting')
          timers.current.push(window.setTimeout(() => setFlash(null), 1300))
        }
      },
      onMicLocked: setMicLocked,
      onSpeaking: setSpeaking,
    }
    session.current = createPipecatSession(handlers)
    try {
      const id = await sessionId.current!
      await session.current.connect({ level, scenario, uiLang: lang, pace, sessionId: id, teacherId: speaker.current ?? undefined })
    } catch (e) {
      setStatus('error')
      setDetail(String((e as Error).message ?? e))
    }
  }

  /** Push-to-talk in a spoken chat: the first press starts the learner's line, the second sends it. */
  function toggleTalk() {
    if (!session.current || status !== 'live') return
    if (talking) {
      session.current.talk(false)
      setTalking(false)
      return
    }
    if (micLocked) return
    stopSpeaking()
    session.current.talk(true)
    setTalking(true)
  }
  const talkRef = useRef(toggleTalk)
  talkRef.current = toggleTalk
  // Space starts and sends a line during a spoken chat (not while typing in a field).
  useEffect(() => {
    if (!voiceChat || status !== 'live') return
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (e.code !== 'Space' || e.repeat || el?.closest('input, textarea, select, [contenteditable="true"]')) return
      e.preventDefault()
      talkRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [voiceChat, status])

  /** "Start over": the unfinished chat is set aside (never scored) and a new round begins, with the teacher picker again. */
  async function startOver() {
    setRestart('busy')
    closing.current = true
    clearTimeout(draftTimer.current)
    saveNow.current = null
    session.current?.disconnect()
    tutorAbort.current?.abort()
    stopSpeaking()
    try {
      const id = await sessionId.current
      if (id) await backend.discardSession(id)
    } catch {
      /* opening the next chat sets the old one aside on the server anyway */
    }
    onRestart()
  }

  async function end() {
    session.current?.disconnect()
    closing.current = true
    clearTimeout(draftTimer.current)
    saveNow.current = null
    setEnding(true)
    setEndError('')
    try {
      const id = await sessionId.current!
      // a bubble the teacher never filled has no text: not sent (with the AI teacher service the server scores its own copy anyway)
      onEnd(await backend.completeSession(id, messages.filter((m) => m.text), (Date.now() - startedAt.current) / 1000))
    } catch (e) {
      setEndError(t('chat.saveError', { msg: (e as Error).message }))
      setEnding(false)
      closing.current = false
    }
  }

  const statusText =
    endError ||
    switchNote ||
    (resumedLines.current !== null && messages.length <= resumedLines.current && status === 'idle' && !ending ? t('chat.resumed') : '') ||
    (status === 'error' ? detail : status === 'connecting' ? t('chat.connecting') : ending ? t('chat.analysing') : talking || speaking === 'user' ? t('chat.listening') : speaking === 'bot' ? t('chat.speaking') : t('chat.idle', { level: scenario.level }))
  const bad = !!endError || status === 'error'
  const statusIcon = bad ? 'ph-warning-circle' : status === 'connecting' ? 'ph-circle-notch' : 'ph-chat-circle-dots'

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
      {past && <PastSessionsModal backend={backend} scenarioId={scenario.id} onClose={() => setPast(false)} />}
      {restart && (
        <Modal title={t('chat.restartTitle')} onClose={() => restart === 'ask' && setRestart(null)} width={440}>
          <p style={{ margin: 0 }}>{t('chat.restartText')}</p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-ghost" data-restart-cancel disabled={restart === 'busy'} onClick={() => setRestart(null)}>{t('chat.restartCancel')}</button>
            <button type="button" className="btn btn-primary" data-restart-confirm disabled={restart === 'busy'} onClick={startOver}><i className="ph ph-arrow-counter-clockwise" />{t('chat.restartBtn')}</button>
          </div>
        </Modal>
      )}
      <div className="elev-sm chatmain">
        <div className="chathead">
          <button
            ref={stage}
            type="button"
            className="btn btn-ghost chat-mascot"
            data-emma-stage
            title={t('chat.emmaTip')}
            aria-label={t('chat.hintBtn')}
            onMouseEnter={() => setHover(true)}
            onMouseLeave={() => setHover(false)}
            onClick={() => {
              setFlash('happy')
              timers.current.push(window.setTimeout(() => setFlash(null), 900))
              setHintWord(scenario.targets.find((w) => !used.includes(w.toLowerCase())) ?? scenario.targets[0])
              setInfo(true)
            }}
          >
            <Emma mode={mode} size={35} hover={hover} look={look} />
          </button>
          <div className="chat-identity">
            <h1 className="chat-title">{shown.title}{tutor && teacherName && <span className="card-meta" style={{ display: 'inline', fontSize: 14 }}> · {t('chat.withTeacher', { name: teacherName })}</span>}</h1>
            <div className="chat-status" data-status={bad ? 'error' : status} data-speaking={talking ? 'user' : speaking}>
              {status === 'live' && !bad ? <Logo size={15} color="currentColor" animate={speaking !== null} /> : <i className={`ph ${statusIcon}`} aria-hidden />}
              <span>{statusText}</span>
            </div>
          </div>
          <div className="chat-head-actions">
            <button className="btn btn-ghost only-mobile" aria-label={t('chat.info')} aria-expanded={info} onClick={() => setInfo(!info)} style={{ padding: 8 }}><i className={`ph ${info ? 'ph-x' : 'ph-info'}`} style={{ fontSize: 22 }} /></button>
            {tutor && teachers.length > 1 && (
              <button className="btn btn-ghost" data-change-teacher onClick={() => setPicker('switch')} disabled={streaming} title={t('chat.changeTeacher')} aria-label={t('chat.changeTeacher')} style={{ padding: 8 }}><i className="ph ph-users-three" style={{ fontSize: 22 }} /></button>
            )}
            <button type="button" className="btn btn-ghost" data-past-sessions onClick={() => setPast(true)} title={t('chat.pastBtn')} aria-label={t('chat.pastBtn')} style={{ padding: 8 }}><i className="ph ph-clock-counter-clockwise" style={{ fontSize: 20 }} /><span className="hide-narrow">{t('chat.pastBtn')}</span></button>
            <button type="button" className="btn btn-ghost" data-start-over disabled={ending || !opened || streaming || restart !== null} onClick={() => setRestart('ask')} title={t('chat.restartBtn')} aria-label={t('chat.restartBtn')} style={{ padding: 8 }}><i className="ph ph-arrow-counter-clockwise" style={{ fontSize: 20 }} /><span className="hide-narrow">{t('chat.restartBtn')}</span></button>
            <button type="button" className="btn btn-secondary" disabled={ending || !opened || restart === 'busy'} aria-busy={ending} onClick={end}>
              {ending && <i className="ph ph-circle-notch" aria-hidden />}{ending ? t('chat.saving') : t('chat.end')}
            </button>
          </div>
        </div>
        <div ref={box} className="msgs">
          {messages.map((m, i) => (
            <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: m.who === 'me' ? 'flex-end' : 'flex-start' }}>
              {(m.text || !m.parts) && (
                <div className={`bubble ${m.who === 'me' ? 'me' : 'ai'}`}>
                  {m.parts?.length
                    ? m.parts.map((p, j) => (
                        <span key={j} lang={p.lang} data-seg={p.lang} style={p.lang === 'vi' ? { fontStyle: 'italic', opacity: 0.8 } : undefined}>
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
                  <div><s>{m.fix.wrong}</s> <i className="ph ph-arrow-right" aria-hidden />{' '}<b>{m.fix.right}</b></div>
                  {m.fix.why && <div style={{ fontSize: 13 }}>{m.fix.why}</div>}
                </div>
              )}
            </div>
          ))}
          {thinking && <div data-thinking className="bubble ai typing" style={{ alignSelf: 'flex-start' }} aria-label={t('chat.thinking')}><i /><i /><i /></div>}
          {interim && <div style={{ alignSelf: 'flex-end' }} className="bubble interim">{interim}</div>}
        </div>
        <div className="composer">
          <button type="button" onClick={toggleMic} aria-pressed={live} aria-label={t(voiceChat ? (live ? 'chat.voiceEnd' : 'chat.voiceStart') : 'chat.mic')} title={voiceChat ? t(live ? 'chat.voiceEnd' : 'chat.voiceStart') : undefined} disabled={voiceChat && !live && streaming} className={`micbtn ${live ? 'on' : ''}`} data-status={status} data-recording={voiceChat ? talking : status === 'live'}>
            <i className={`ph ${live ? 'ph-stop' : 'ph-microphone'}`} aria-hidden />
          </button>
          {voiceChat && live ? (
            <button
              type="button"
              data-talk
              className={`btn ${talking ? 'btn-primary' : 'btn-secondary'}`}
              aria-pressed={talking}
              disabled={status !== 'live' || (micLocked && !talking)}
              onClick={toggleTalk}
            >
              <i className={`ph ${talking ? 'ph-paper-plane-right' : 'ph-microphone'}`} />
              {status !== 'live' ? t('chat.connecting') : talking ? t('chat.talkSend') : micLocked ? t('chat.talkWait') : t('chat.talkStart')}
            </button>
          ) : (
            <>
              <input
                className="input"
                value={draft}
                disabled={!typing || live}
                onChange={(e) => setDraft(e.target.value)}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                onKeyDown={(e) => e.key === 'Enter' && sendText()}
                placeholder={!typing ? t('chat.voiceOnly') : live ? t('chat.listeningPh') : t('chat.typePh')}
              />
              <button type="button" className="btn btn-secondary" disabled={!typing || live || thinking || streaming} onClick={sendText} aria-label={t('chat.send')}>
                <i className="ph ph-paper-plane-right" /><span className="hide-narrow">{t('chat.send')}</span>
              </button>
            </>
          )}
        </div>
      </div>
      <div className={`chatside${info ? ' open' : ''}`}>
        <div className="card elev-sm side-card">
          <div className="card-kicker">{t('chat.goal')}</div>
          <div style={{ fontSize: 15, lineHeight: 1.5 }}>{shown.goal}</div>
          <div className="card-kicker" style={{ marginTop: 6 }}>{t('chat.wordsUsed', { n: scenario.targets.filter((w) => used.includes(w.toLowerCase())).length, t: scenario.targets.length })}</div>
          <ul className="chips" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {scenario.targets.map((w) => {
              const d = used.includes(w.toLowerCase())
              return <li key={w} className={`chip${d ? ' done' : ''}`} data-used={d}>{d && <i className="ph ph-check" />}{w}</li>
            })}
          </ul>
        </div>
        <div className="card elev-sm side-card">
          <div className="card-kicker">{t('chat.liveCorr')}</div>
          <button type="button" className="togglerow" aria-pressed={fixOn} onClick={() => setFixOn(!fixOn)}>
            {fixOn ? t('chat.showCorr') : t('chat.hideCorr')}
            <span className="switch" data-on={fixOn}><span /></span>
          </button>
          <button className="btn btn-secondary" onClick={() => setHintWord(scenario.targets[0])}>
            <i className="ph ph-lightbulb" />{t('chat.hintBtn')}
          </button>
          <div style={{ fontSize: 14, color: 'var(--color-accent-ink)', lineHeight: 1.4 }}>{hintWord && t('chat.hint', { word: hintWord })}</div>
        </div>
      </div>
    </div>
  )
}

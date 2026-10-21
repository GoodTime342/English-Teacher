import { useEffect, useRef, useState } from 'react'
import { GENERIC_REPLIES, checkGrammar, type ChatMsg, type Scenario } from './data'
import { createMockSession, createPipecatSession, type VoiceSession, type VoiceStatus } from './voice'

export type Result = { messages: ChatMsg[]; seconds: number; scenario: Scenario }
type Props = { scenario: Scenario; level: string; demo: boolean; fixOn: boolean; setFixOn: (v: boolean) => void; onEnd: (r: Result) => void }

export default function Chat({ scenario, level, demo, fixOn, setFixOn, onEnd }: Props) {
  const [messages, setMessages] = useState<ChatMsg[]>([{ who: 'ai', text: scenario.opener }])
  const [draft, setDraft] = useState('')
  const [interim, setInterim] = useState('')
  const [status, setStatus] = useState<VoiceStatus>('idle')
  const [detail, setDetail] = useState('')
  const [speaking, setSpeaking] = useState<'user' | 'bot' | null>(null)
  const [hint, setHint] = useState('')
  const session = useRef<VoiceSession | null>(null)
  const turn = useRef(0)
  const startedAt = useRef(Date.now())
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current && (box.current.scrollTop = box.current.scrollHeight) }, [messages, interim])
  useEffect(() => () => session.current?.disconnect(), [])

  const used = messages.filter((m) => m.who === 'me').map((m) => m.text.toLowerCase()).join(' ')
  const live = status === 'live' || status === 'connecting'

  function sendText() {
    const t = draft.trim()
    if (!t) return
    setDraft('')
    setHint('')
    setMessages((m) => [...m, { who: 'me', text: t, fix: checkGrammar(t) }])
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
        setMessages((m) => [...m, { who: 'me', text, fix: checkGrammar(text) }])
      },
      onBotText: (text: string) => setMessages((m) => [...m, { who: 'ai', text }]),
      onSpeaking: setSpeaking,
    }
    session.current = (demo ? createMockSession : createPipecatSession)(handlers)
    await session.current.connect({ level, scenario })
  }

  function end() {
    session.current?.disconnect()
    onEnd({ messages, seconds: (Date.now() - startedAt.current) / 1000, scenario })
  }

  const statusText =
    status === 'error' ? detail : status === 'connecting' ? 'Connecting…' : speaking === 'user' ? 'Listening to you…' : speaking === 'bot' ? 'Emma is speaking' : `Emma is listening · ${scenario.level}`

  return (
    <div className="chatgrid">
      <div className="elev-sm chatmain">
        <div className="chathead">
          <div className="avatar">E</div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 14, fontWeight: 500 }}>{scenario.title}</div>
            <div style={{ fontSize: 12, color: status === 'error' ? '#e58a8a' : 'var(--color-accent-400)' }}>{statusText}</div>
          </div>
          <button className="btn btn-secondary" onClick={end}>End session</button>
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
          {interim && <div style={{ alignSelf: 'flex-end' }} className="bubble" ><span style={{ opacity: 0.6 }}>{interim}</span></div>}
        </div>
        <div className="composer">
          <button onClick={toggleMic} aria-label="Microphone" className={`micbtn ${live ? 'on' : ''}`}>
            <i className={`ph ${live ? 'ph-stop' : 'ph-microphone'}`} />
          </button>
          <input
            className="input"
            style={{ flex: 1, minHeight: 40 }}
            value={draft}
            disabled={!demo || live}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && sendText()}
            placeholder={!demo ? 'Voice only. Tap the mic to speak' : live ? 'Listening…' : 'Type or tap the mic to speak'}
          />
          <button className="btn btn-primary" style={{ minHeight: 40 }} disabled={!demo || live} onClick={sendText}>
            Send <i className="ph ph-paper-plane-right" />
          </button>
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, overflow: 'auto' }}>
        <div className="card elev-sm"><div className="card-kicker">Goal</div><div style={{ fontSize: 14, lineHeight: 1.5 }}>{scenario.goal}</div></div>
        <div className="card elev-sm" style={{ gap: 10 }}>
          <div className="card-kicker">Target words</div>
          {scenario.targets.map((w) => {
            const d = used.includes(w)
            return (
              <div key={w} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: d ? 'var(--color-text)' : 'var(--color-neutral-400)' }}>
                <i className={`ph ${d ? 'ph-check-circle' : 'ph-circle'}`} style={{ color: d ? 'var(--color-accent)' : 'var(--color-neutral-600)' }} />
                {w}
              </div>
            )
          })}
        </div>
        <div className="card elev-sm" style={{ gap: 10 }}>
          <div className="card-kicker">Live corrections</div>
          <button className="togglerow" onClick={() => setFixOn(!fixOn)}>
            {fixOn ? 'Show during chat' : 'Hidden until the end'}
            <span className="switch" style={{ background: fixOn ? 'var(--color-accent)' : 'var(--color-neutral-700)' }}>
              <span style={{ left: fixOn ? 17 : 3 }} />
            </span>
          </button>
          <button className="btn btn-secondary" onClick={() => setHint(`Try: "${scenario.targets[0]}" in a full sentence.`)}>
            <i className="ph ph-lightbulb" />Need a hint?
          </button>
          <div style={{ fontSize: 13, color: 'var(--color-accent-300)', lineHeight: 1.4 }}>{hint}</div>
        </div>
      </div>
    </div>
  )
}

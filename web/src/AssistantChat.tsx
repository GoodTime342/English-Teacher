import { useEffect, useRef, useState } from 'react'
import type { Backend } from './backend'
import { useI18n } from './i18n'

type Turn = { who: 'me' | 'ai'; text: string }

/** The chatbot assistant inside the round chat button: ask about an English word, grammar, how to say something, or just chat.
 *  The conversation stays while the page is open (it is kept by the parent, so closing the pop-up does not lose it). */
export default function AssistantChat({ backend, turns, setTurns }: { backend: Backend; turns: Turn[]; setTurns: (f: (t: Turn[]) => Turn[]) => void }) {
  const { t } = useI18n()
  const [draft, setDraft] = useState('')
  const [waiting, setWaiting] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { box.current && (box.current.scrollTop = box.current.scrollHeight) }, [turns, waiting])
  useEffect(() => input.current?.focus(), [])

  async function send() {
    const text = draft.trim()
    if (!text || waiting) return
    setDraft('')
    const soFar = [...turns, { who: 'me' as const, text }]
    setTurns(() => soFar)
    setWaiting(true)
    let reply: string
    try {
      reply = (await backend.assistantReply(soFar)).reply
    } catch {
      reply = t('asst.error')
    }
    setWaiting(false)
    setTurns((cur) => [...cur, { who: 'ai', text: reply }])
  }

  return (
    <div data-assistant style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div ref={box} data-asst-msgs style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 300, minHeight: 120, overflowY: 'auto' }}>
        <div data-asst-turn="ai" className="bubble" style={{ alignSelf: 'flex-start', background: 'var(--color-neutral-800)', maxWidth: '88%', fontSize: 13 }}>{t('asst.hello')}</div>
        {turns.map((m, i) => (
          <div key={i} data-asst-turn={m.who} className="bubble" style={{ alignSelf: m.who === 'me' ? 'flex-end' : 'flex-start', background: m.who === 'me' ? 'var(--color-accent-800)' : 'var(--color-neutral-800)', maxWidth: '88%', fontSize: 13, overflowWrap: 'anywhere' }}>{m.text}</div>
        ))}
        {waiting && <div data-asst-thinking className="bubble" aria-label={t('asst.thinking')} style={{ alignSelf: 'flex-start', background: 'var(--color-neutral-800)' }}>…</div>}
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        <input ref={input} data-asst-input className="input" style={{ flex: 1, minHeight: 36, minWidth: 0 }} value={draft} maxLength={500} placeholder={t('asst.ph')} aria-label={t('asst.ph')} onChange={(ev) => setDraft(ev.target.value)} onKeyDown={(ev) => ev.code === 'Enter' && send()} />
        <button type="button" className="btn btn-primary" data-asst-send disabled={waiting || !draft.trim()} aria-label={t('chat.send')} onClick={send} style={{ minHeight: 36, padding: '0 12px' }}><i className="ph ph-paper-plane-right" /></button>
      </div>
    </div>
  )
}

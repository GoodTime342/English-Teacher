import { useEffect, useRef, useState } from 'react'
import type { Backend } from '../backend'
import { createMockSession, createPipecatSession, type VoiceHandlers, type VoiceSession, type VoiceStatus } from '../audio/voice'
import { stopSpeaking } from '../audio/speech'
import { useI18n, type Key } from '../i18n'
import Mascot from '../profile/Mascot'
import { isMascot, type MascotId } from '../profile/mascots'
import Modal from '../ui/Modal'
import type { User } from '../types'

/** The bot marks the language of a line with tags such as <vi>…</vi>; the learner should only see the words. */
const clean = (s: string) => s.replace(/<\/?[a-z]{2,8}>/gi, '').replace(/\s+/g, ' ').trim()

type Line = { who: 'me' | 'buddy'; text: string }

/** Talk out loud with the learner's study buddy: a big window with the buddy as the one who answers (it steps and flaps while it speaks),
 *  and what each side says shown as it goes. It is a free conversation: no scenario, at the learner's level and pace. */
export default function TalkModal({ backend, user, demo, onClose }: { backend: Backend; user: User; demo: boolean; onClose: () => void }) {
  const { t, lang } = useI18n()
  const buddy: MascotId = isMascot(user.settings.mascot) ? user.settings.mascot : 'pip'
  const name = t(`mascot.${buddy}.n` as Key).split(' ')[0]
  const [status, setStatus] = useState<VoiceStatus>('idle')
  const [problem, setProblem] = useState('')
  const [speaking, setSpeaking] = useState<'user' | 'bot' | null>(null)
  const [lines, setLines] = useState<Line[]>([])
  const [interim, setInterim] = useState('')
  const [muted, setMuted] = useState(false)
  const session = useRef<VoiceSession | null>(null)
  const history = useRef<{ who: 'me' | 'ai'; text: string }[]>([])
  const scroll = useRef<HTMLDivElement>(null)

  // what was said is kept (once) when the conversation ends or the window closes
  const keep = () => { const h = history.current.filter((m) => m.text); history.current = []; if (h.length >= 2) void backendRef.current.saveTalk(h).catch(() => undefined) }
  const backendRef = useRef(backend)
  const keepRef = useRef(keep)
  useEffect(() => { backendRef.current = backend; keepRef.current = keep })
  useEffect(() => () => { session.current?.disconnect(); stopSpeaking(); keepRef.current() }, [])
  useEffect(() => { scroll.current?.scrollTo({ top: scroll.current.scrollHeight, behavior: 'smooth' }) }, [lines, interim])

  const say = (who: Line['who'], raw: string) => { const text = clean(raw); if (text) add(who, text) }
  const add = (who: Line['who'], text: string) => setLines((l) => (who === 'buddy' && l.at(-1)?.who === 'buddy' ? [...l.slice(0, -1), { who, text: `${l.at(-1)!.text} ${text}`.trim() }] : [...l, { who, text }]))

  function start() {
    setProblem('')
    setLines([])
    keep()
    history.current = []
    const handlers: VoiceHandlers = {
      onStatus: (s, detail) => { setStatus(s); if (s === 'error') setProblem(detail ?? ''); if (s === 'idle') setSpeaking(null) },
      onUserText: (text, final) => { if (final) { setInterim(''); say('me', text); history.current.push({ who: 'me', text: clean(text) }) } else setInterim(clean(text)) },
      onBotText: (text) => { say('buddy', text); const c = clean(text); if (c) { const h = history.current; if (h.at(-1)?.who === 'ai') h.at(-1)!.text += ' ' + c; else h.push({ who: 'ai', text: c }) } },
      onSpeaking: setSpeaking,
    }
    // the demo (browser speech) answers through the assistant; the real bot answers by itself
    const reply = async () => {
      const r = await backend.assistantReply(history.current.slice(-8)) // the learner's line is already in the history
      return r.reply
    }
    const s = demo ? createMockSession(handlers, reply) : createPipecatSession(handlers)
    session.current = s
    void s.connect({ level: user.level, uiLang: lang === 'vi' ? 'vi' : 'en', pace: user.settings.pace })
  }
  function stop() {
    keep()
    session.current?.disconnect()
    session.current = null
    stopSpeaking()
    setStatus('idle')
    setSpeaking(null)
    setInterim('')
    setMuted(false)
  }
  const mute = () => { session.current?.setMuted(!muted); setMuted(!muted) }

  const live = status === 'live'
  const caption = status === 'connecting' ? t('talk.connecting') : speaking === 'bot' ? t('talk.speaking', { name }) : speaking === 'user' ? t('talk.listening') : live ? t(muted ? 'talk.muted' : 'talk.yourTurn') : t('talk.hint', { name })

  return (
    <Modal title={t('talk.title', { name })} onClose={onClose} width={1040}>
      <div data-talk style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
        <div data-talk-buddy data-speaking={speaking ?? ''} style={{ position: 'relative', width: 280, height: 280, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '50%', background: 'color-mix(in srgb, var(--color-accent) 12%, transparent)', boxShadow: speaking ? `0 0 0 10px color-mix(in srgb, var(--color-accent) ${speaking === 'bot' ? 22 : 12}%, transparent)` : undefined, transition: 'box-shadow .25s' }}>
          <Mascot id={buddy} size={236} moving={speaking === 'bot'} label={name} />
        </div>
        <div role="status" data-talk-caption style={{ fontSize: 14, color: 'var(--color-neutral-400)', textAlign: 'center' }}>{caption}</div>

        <div ref={scroll} data-talk-lines style={{ width: '100%', height: 'min(34vh, 320px)', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, padding: '4px 2px' }}>
          {lines.map((l, i) => (
            <div key={i} data-line={l.who} style={{ alignSelf: l.who === 'me' ? 'flex-end' : 'flex-start', maxWidth: '80%', padding: '8px 14px', borderRadius: 16, fontSize: 15, lineHeight: 1.45, background: l.who === 'me' ? 'var(--color-accent)' : 'var(--color-surface-2, rgba(127,127,127,.14))', color: l.who === 'me' ? '#fff' : 'inherit' }}>{l.text}</div>
          ))}
          {interim && <div style={{ alignSelf: 'flex-end', maxWidth: '80%', padding: '8px 14px', borderRadius: 16, fontSize: 15, opacity: 0.55, border: '1px dashed var(--color-divider)' }}>{interim}</div>}
        </div>

        {problem && <div role="alert" data-talk-error style={{ color: 'var(--color-danger)', fontSize: 13, textAlign: 'center' }}>{t('talk.error')} {problem}</div>}

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
          {status === 'idle' || status === 'error' ? (
            <button type="button" className="btn btn-primary" data-talk-start onClick={start} style={{ padding: '14px 28px', fontSize: 16 }}><i className="ph ph-microphone" />{t(status === 'error' ? 'talk.retry' : 'talk.start')}</button>
          ) : (
            <>
              <button type="button" className="btn btn-secondary" data-talk-mute aria-pressed={muted} disabled={!live} onClick={mute}><i className={`ph ${muted ? 'ph-microphone-slash' : 'ph-microphone'}`} />{t(muted ? 'talk.unmute' : 'talk.mute')}</button>
              <button type="button" className="btn btn-primary" data-talk-end onClick={stop} style={{ background: 'var(--color-danger)', borderColor: 'var(--color-danger)' }}><i className="ph ph-phone-disconnect" />{t('talk.end')}</button>
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}

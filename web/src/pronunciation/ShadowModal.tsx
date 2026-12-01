import { useEffect, useMemo, useRef, useState } from 'react'
import type { Backend } from '../backend'
import { band } from './scoreBand'
import { useI18n, type Key } from '../i18n'
import KaraokeText from '../audio/KaraokeText'
import { NOTHING, splitWords, wordAtChar, type Progress } from '../audio/karaoke'
import Modal from '../ui/Modal'
import Segmented from '../ui/Segmented'
import { SPEED_RATE, SPEEDS, START_DELAY_MS, TAIL_MS, type Speed } from './shadow'
import { speak, stopSpeaking } from '../audio/speech'
import type { PronResult } from '../types'
import { useRecorder } from '../audio/useRecorder'
import { recordingToWav } from '../audio/wav'

const ERRORS: Record<string, Key> = { ai_off: 'coach.errOff', ai_failed: 'coach.errFailed', rate_limited: 'coach.errRate', too_long: 'coach.errLong', empty: 'coach.errEmpty', not_wav: 'coach.errFailed' }
type Phase = 'ready' | 'listen' | 'shadow' | 'scoring' | 'done'

/** Shadowing one sentence: listen to the voice, then say it along with the voice (the microphone is on while it reads and for a moment
 *  after, because the learner is a word behind) and get the recording scored like in the pronunciation coach. */
export default function ShadowModal({ backend, sentence, onClose, onScored }: { backend: Backend; sentence: string; onClose: () => void; onScored?: (r: PronResult) => void }) {
  const { t } = useI18n()
  const rec = useRecorder()
  const [speed, setSpeed] = useState<Speed>('slow')
  const [phase, setPhase] = useState<Phase>('ready')
  const [char, setChar] = useState<number | null>(null) // the character the voice has reached
  const [result, setResult] = useState<PronResult | null>(null)
  const [error, setError] = useState('')
  const sent = useRef<Blob | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const words = useMemo(() => splitWords(sentence), [sentence])
  const url = useMemo(() => (rec.blob ? URL.createObjectURL(rec.blob) : null), [rec.blob])
  const player = useRef<HTMLAudioElement>(null)
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  useEffect(() => () => { window.clearTimeout(timer.current); stopSpeaking() }, [])

  const voice = (onend: () => void) =>
    speak(sentence, { rate: SPEED_RATE[speed], onstart: () => setChar(-1), onboundary: setChar, onend: () => (setChar(null), onend()) })

  const listen = () => {
    setPhase('listen')
    voice(() => setPhase('ready'))
  }
  const begin = () => {
    stopSpeaking()
    setError('')
    setResult(null)
    sent.current = null
    setPhase('shadow')
    void rec.start()
  }
  // the recording has started: the voice follows a moment later, and the recording goes on a little after it
  useEffect(() => {
    if (phase !== 'shadow' || rec.state !== 'recording') return
    timer.current = window.setTimeout(() => voice(() => { timer.current = window.setTimeout(rec.stop, TAIL_MS) }), START_DELAY_MS)
    return () => window.clearTimeout(timer.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, rec.state === 'recording'])
  // the microphone could not start: back to the start (the problem is shown)
  useEffect(() => { if (phase === 'shadow' && rec.problem) setPhase('ready') }, [phase, rec.problem])
  // a finished recording is scored
  useEffect(() => {
    if (!rec.blob || sent.current === rec.blob) return
    sent.current = rec.blob
    setPhase('scoring')
    recordingToWav(rec.blob)
      .then((wav) => backend.pronAssess(sentence, wav))
      .then((r) => (setResult(r), setPhase('done'), onScored?.(r)))
      .catch((e) => {
        const m = String((e as Error).message ?? e)
        const code = Object.keys(ERRORS).find((c) => m.includes(c))
        setError(t(code ? ERRORS[code] : m.includes('offline') ? 'coach.errOffline' : 'coach.errFailed'))
        setPhase('ready')
      })
  }, [rec.blob, backend, sentence, onScored, t])

  const at = char !== null && char >= 0 ? wordAtChar(words, char) : -1
  const follow: Progress = at >= 0 ? { done: at, current: at, fraction: 0.6 } : NOTHING
  const busy = phase === 'shadow' || phase === 'scoring'
  const a = result?.assessment
  const weak = a?.words.filter((w) => w.problem || w.said || w.score < 75) ?? []
  const micProblem = rec.problem && t(`coach.mic.${rec.problem}` as Key)

  return (
    <Modal title={t('shadow.title2')} onClose={() => (stopSpeaking(), onClose())} width={560}>
      <div data-shadow style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {url && <audio ref={player} src={url} preload="auto" style={{ display: 'none' }} />}
        <div data-shadow-target style={{ fontSize: 22, fontWeight: 500, lineHeight: 1.4, overflowWrap: 'anywhere' }}><KaraokeText text={sentence} progress={follow} /></div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="card-meta">{t('shadow.speed')}</span>
          <Segmented label={t('shadow.speed')} value={speed} onChange={setSpeed} options={SPEEDS.map((s) => ({ value: s, label: t(s === 'slow' ? 'shadow.slow' : 'shadow.normal') }))} />
        </div>

        {phase !== 'done' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'flex-start' }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-secondary" data-shadow-listen disabled={busy} onClick={listen}><i className="ph ph-speaker-high" />{t('shadow.listen')}</button>
              <button type="button" className="btn btn-primary" data-shadow-go disabled={busy} onClick={begin}><i className="ph ph-microphone" />{t('shadow.go')}</button>
            </div>
            <div data-shadow-state className="card-meta" role="status">
              {phase === 'scoring' ? t('coach.scoring') : phase === 'shadow' ? (rec.state === 'recording' ? t('shadow.now') : t('shadow.finishing')) : t('shadow.hint')}
            </div>
            {phase === 'ready' && <div className="card-meta">{t('shadow.headphones')}</div>}
          </div>
        )}
        {micProblem && <div role="alert" data-shadow-error style={{ fontSize: 13, color: 'var(--color-danger)' }}>{micProblem}</div>}
        {error && <div role="alert" data-shadow-error style={{ fontSize: 13, color: 'var(--color-danger)' }}>{error}</div>}

        {a && result && (
          <div data-shadow-result style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
              <div data-shadow-score={a.overall} role="img" aria-label={t('coach.scoreIs', { n: a.overall })} style={{ width: 84, height: 84, borderRadius: '50%', display: 'grid', placeItems: 'center', flex: 'none', fontSize: 30, fontWeight: 600, color: band(a.overall), boxShadow: `inset 0 0 0 6px ${band(a.overall)}`, background: 'var(--color-surface)' }}>{a.overall}</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                <div style={{ fontSize: 14, lineHeight: 1.45 }}>{a.summary}</div>
                <div className="card-meta">{t('coach.heard')}: “{a.heard || '…'}”</div>
                <div className="card-meta">{t('coach.best', { n: result.best, tries: result.tries })}</div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {a.words.map((w, i) => <span key={i} data-shadow-word={w.word} data-word-score={w.score} title={w.said ? `${t('coach.said')}: ${w.said}` : undefined} style={{ padding: '4px 10px', borderRadius: 999, fontSize: 14, color: band(w.score), boxShadow: `inset 0 0 0 1.5px ${band(w.score)}` }}>{w.word} <b style={{ fontWeight: 600 }}>{w.score}</b></span>)}
            </div>
            {weak.slice(0, 3).map((w, i) => (
              <div key={i} className="card" style={{ padding: 12, gap: 4, border: '1px solid var(--color-divider)' }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}><b>{w.word}</b>{w.ipa && <span style={{ color: 'var(--color-accent-300)' }}>{w.ipa}</span>}</div>
                {w.problem && <div style={{ fontSize: 13 }}>{w.problem}</div>}
                {w.tip && <div style={{ fontSize: 13, color: 'var(--color-accent-300)' }}>{w.tip}</div>}
              </div>
            ))}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {url && <button type="button" className="btn btn-secondary" data-shadow-replay onClick={() => { const p = player.current; if (p) { p.currentTime = 0; void p.play() } }}><i className="ph ph-play" />{t('coach.replay')}</button>}
              <button type="button" className="btn btn-primary" data-shadow-again onClick={() => { rec.reset(); setResult(null); setPhase('ready') }}><i className="ph ph-arrow-counter-clockwise" />{t('shadow.again')}</button>
              <button type="button" className="btn btn-ghost" onClick={() => (stopSpeaking(), onClose())}>{t('common.close')}</button>
            </div>
            <div className="card-meta" style={{ fontSize: 11 }}>{t('coach.aiNote')}</div>
          </div>
        )}
      </div>
    </Modal>
  )
}

import { useEffect, useMemo, useRef, useState } from 'react'
import type { Backend } from './backend'
import { useI18n, type Key } from './i18n'
import Modal from './Modal'
import PronounceButtons from './PronounceButtons'
import type { PronResult } from './types'
import { MAX_SECONDS, useRecorder } from './useRecorder'
import { recordingToWav } from './wav'

/** A colour for a score: green from 85, the accent from 70, amber from 50, red below. */
export const band = (score: number) => (score >= 85 ? '#2e9e5b' : score >= 70 ? 'var(--color-accent)' : score >= 50 ? '#c8902a' : 'var(--color-danger)')

const ERRORS: Record<string, Key> = { ai_off: 'coach.errOff', ai_failed: 'coach.errFailed', rate_limited: 'coach.errRate', too_long: 'coach.errLong', empty: 'coach.errEmpty', not_wav: 'coach.errFailed', target_invalid: 'coach.errTarget' }

/** Practise saying one word or sentence: listen, record, and get it scored in detail (the score of the whole, of each word, the
 *  sounds to work on and a tip), by the AI listening to the recording. */
export default function CoachModal({ backend, target, onClose, onScored }: { backend: Backend; target: string; onClose: () => void; onScored?: (r: PronResult) => void }) {
  const { t } = useI18n()
  const rec = useRecorder()
  const [ipa, setIpa] = useState<string | null>(null)
  const [result, setResult] = useState<PronResult | null>(null)
  const [scoring, setScoring] = useState(false)
  const [error, setError] = useState('')
  const sent = useRef<Blob | null>(null)
  const url = useMemo(() => (rec.blob ? URL.createObjectURL(rec.blob) : null), [rec.blob])
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])

  useEffect(() => {
    const words = target.match(/[A-Za-z]+(?:'[A-Za-z]+)?/g) ?? []
    backend.pronIpa(words.slice(0, 20)).then((m) => setIpa(words.every((w) => m[w]) ? words.map((w) => m[w]).join(' ') : null), () => undefined)
  }, [backend, target])

  // when a recording is ready it is scored
  useEffect(() => {
    if (!rec.blob || sent.current === rec.blob) return
    sent.current = rec.blob
    setScoring(true)
    setError('')
    recordingToWav(rec.blob)
      .then((wav) => backend.pronAssess(target, wav))
      .then((r) => (setResult(r), onScored?.(r)))
      .catch((e) => {
        const m = String((e as Error).message ?? e)
        const code = Object.keys(ERRORS).find((c) => m.includes(c))
        setError(t(code ? ERRORS[code] : m.includes('offline') ? 'coach.errOffline' : 'coach.errFailed'))
      })
      .finally(() => setScoring(false))
  }, [rec.blob, backend, target, onScored, t])

  const again = () => { setResult(null); setError(''); sent.current = null; rec.reset() }
  const micProblem = rec.problem && t(`coach.mic.${rec.problem}` as Key)
  const sentence = target.trim().includes(' ')
  const a = result?.assessment
  const weak = a?.words.filter((w) => w.problem || w.said || w.score < 75) ?? []

  return (
    <Modal title={t('coach.title')} onClose={onClose} width={560}>
      <div data-coach style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div data-coach-target style={{ fontSize: sentence ? 20 : 32, fontWeight: 500, overflowWrap: 'anywhere' }}>{target}</div>
          {ipa && <div data-coach-ipa style={{ fontSize: 18, color: 'var(--color-accent-300)', fontFamily: 'var(--font-body)' }}>{ipa}</div>}
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><PronounceButtons word={target} /><span className="card-meta">{t('coach.listenFirst')}</span></div>
        </div>

        {!result && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '8px 0' }}>
            <button type="button" data-coach-mic aria-label={t(rec.state === 'recording' ? 'coach.stop' : 'coach.record')} aria-pressed={rec.state === 'recording'} disabled={scoring} onClick={rec.state === 'recording' ? rec.stop : rec.start} className={`micbtn ${rec.state === 'recording' ? 'on' : ''}`} style={{ width: 72, height: 72, fontSize: 30 }}>
              <i className={`ph ${rec.state === 'recording' ? 'ph-stop' : 'ph-microphone'}`} />
            </button>
            <div data-coach-state className="card-meta" role="status">
              {scoring ? t('coach.scoring') : rec.state === 'recording' ? t('coach.recording', { s: rec.seconds.toFixed(1), max: MAX_SECONDS }) : t('coach.record')}
            </div>
            {url && !scoring && !error && <audio src={url} controls style={{ height: 32 }} />}
          </div>
        )}
        {micProblem && <div role="alert" data-coach-error style={{ fontSize: 13, color: 'var(--color-danger)' }}>{micProblem}</div>}
        {error && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start' }}>
            <div role="alert" data-coach-error style={{ fontSize: 13, color: 'var(--color-danger)' }}>{error}</div>
            <button type="button" className="btn btn-secondary" data-coach-again onClick={again}>{t('coach.again')}</button>
          </div>
        )}

        {a && result && (
          <div data-coach-result style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
              <div data-coach-score={a.overall} role="img" aria-label={t('coach.scoreIs', { n: a.overall })} style={{ width: 84, height: 84, borderRadius: '50%', display: 'grid', placeItems: 'center', flex: 'none', fontSize: 30, fontWeight: 600, color: band(a.overall), boxShadow: `inset 0 0 0 6px ${band(a.overall)}`, background: 'var(--color-surface)' }}>{a.overall}</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                <div data-coach-summary style={{ fontSize: 14, lineHeight: 1.45 }}>{a.summary}</div>
                <div className="card-meta" data-coach-heard>{t('coach.heard')}: “{a.heard || '…'}”</div>
                <div className="card-meta" data-coach-best>{t('coach.best', { n: result.best, tries: result.tries })}</div>
              </div>
            </div>

            <div data-coach-words style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {a.words.map((w, i) => (
                <span key={i} data-coach-word={w.word} data-word-score={w.score} title={`${w.ipa}${w.said ? ` · ${t('coach.said')}: ${w.said}` : ''}`} style={{ padding: '4px 10px', borderRadius: 999, fontSize: 14, color: band(w.score), boxShadow: `inset 0 0 0 1.5px ${band(w.score)}` }}>
                  {w.word} <b style={{ fontWeight: 600 }}>{w.score}</b>
                </span>
              ))}
            </div>

            {weak.length > 0 && (
              <div data-coach-problems style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {weak.map((w, i) => (
                  <div key={i} className="card" style={{ padding: 12, gap: 4, border: '1px solid var(--color-divider)' }}>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                      <b>{w.word}</b>
                      {w.ipa && <span style={{ color: 'var(--color-accent-300)' }}>{w.ipa}</span>}
                      {w.said && <span className="card-meta">{t('coach.said')}: “{w.said}”</span>}
                    </div>
                    {w.problem && <div style={{ fontSize: 13 }}>{w.problem}</div>}
                    {w.tip && <div style={{ fontSize: 13, color: 'var(--color-accent-300)' }}>{w.tip}</div>}
                  </div>
                ))}
              </div>
            )}

            {a.sounds.length > 0 && (
              <div data-coach-sounds style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: 13, fontWeight: 500 }}>{t('coach.sounds')}</div>
                {a.sounds.map((s, i) => (
                  <div key={i} style={{ display: 'flex', gap: 10, alignItems: 'baseline', fontSize: 13 }}>
                    <span className="tag tag-neutral" style={{ fontSize: 15 }}>{s.ipa.replace(/\//g, '')}</span>
                    <span>{s.note}</span>
                  </div>
                ))}
              </div>
            )}
            {a.practice && <div data-coach-practice className="card-meta">{t('coach.next')}: {a.practice}</div>}

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-primary" data-coach-again onClick={again}><i className="ph ph-arrow-counter-clockwise" />{t('coach.again')}</button>
              <button type="button" className="btn btn-ghost" onClick={onClose}>{t('common.close')}</button>
            </div>
            <div className="card-meta" style={{ fontSize: 11 }}>{t('coach.aiNote')}</div>
          </div>
        )}
      </div>
    </Modal>
  )
}

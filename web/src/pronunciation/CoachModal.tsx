import { useEffect, useMemo, useRef, useState } from 'react'
import type { Backend } from '../backend'
import { useI18n, type Key } from '../i18n'
import Modal from '../ui/Modal'
import PronounceButtons from '../audio/PronounceButtons'
import type { PronResult } from '../types'
import KaraokeText from '../audio/KaraokeText'
import { NOTHING, progressAt, splitWords, wavSpan, wordAtChar, wordTimes, type Progress } from '../audio/karaoke'
import { MAX_SECONDS, useRecorder } from '../audio/useRecorder'
import { useLiveWords } from '../audio/useLiveWords'
import { recordingToWav } from '../audio/wav'
import { band, tone } from './scoreBand'
import Ring from '../ui/Ring'


const ERRORS: Record<string, Key> = { ai_off: 'coach.errOff', ai_failed: 'coach.errFailed', rate_limited: 'coach.errRate', too_long: 'coach.errLong', empty: 'coach.errEmpty', not_wav: 'coach.errFailed', target_invalid: 'coach.errTarget' }

/** Practise saying one word or sentence: listen, record, and get it scored in detail (the score of the whole, of each word, the
 *  sounds to work on and a tip), by the AI listening to the recording. */
export default function CoachModal({ backend, target, onClose, onScored }: { backend: Backend; target: string; onClose: () => void; onScored?: (r: PronResult) => void }) {
  const { t } = useI18n()
  const rec = useRecorder()
  const [ipa, setIpa] = useState<string | null>(null)
  const [result, setResult] = useState<PronResult | null>(null)
  const [scoring, setScoring] = useState(false)
  const [picked, setPicked] = useState<number | null>(null) // the word of the result tapped for its details
  const [error, setError] = useState('')
  const sent = useRef<Blob | null>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const frame = useRef(0)
  const [span, setSpan] = useState<{ start: number; end: number; duration: number } | null>(null) // where in the recording the learner spoke
  const [replay, setReplay] = useState<Progress | null>(null) // while they listen to themselves: how far the words have got
  const [sampleChar, setSampleChar] = useState<number | null>(null) // while the sample voice reads: the character it has reached
  const words = useMemo(() => splitWords(target), [target])
  const live = useLiveWords(target, rec.state === 'recording')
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
      .then((wav) => (setSpan(wavSpan(wav)), backend.pronAssess(target, wav)))
      .then((r) => (setResult(r), onScored?.(r)))
      .catch((e) => {
        const m = String((e as Error).message ?? e)
        const code = Object.keys(ERRORS).find((c) => m.includes(c))
        setError(t(code ? ERRORS[code] : m.includes('offline') ? 'coach.errOffline' : 'coach.errFailed'))
      })
      .finally(() => setScoring(false))
  }, [rec.blob, backend, target, onScored, t])

  const stopReplay = () => { cancelAnimationFrame(frame.current); audio.current?.pause(); setReplay(null) }
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  /** Listen to the recording again, the words turning green as they were said (timed from where the speech starts and stops). */
  function toggleReplay() {
    const a = audio.current
    if (!a) return
    if (replay) return stopReplay()
    const s = span ?? { start: 0, end: a.duration || 1, duration: a.duration || 1 }
    const times = wordTimes(words.map((w) => w.text), s.start, s.end)
    a.currentTime = 0
    void a.play()
    setReplay(NOTHING)
    const tick = () => {
      if (a.paused || a.ended) return
      setReplay(progressAt(times, a.currentTime))
      frame.current = requestAnimationFrame(tick)
    }
    frame.current = requestAnimationFrame(tick)
  }
  const again = () => { stopReplay(); setSpan(null); setResult(null); setError(''); sent.current = null; rec.reset() }
  const sampleWord = sampleChar !== null && sampleChar >= 0 ? wordAtChar(words, sampleChar) : -1
  // what the green words follow: the recording being played, the learner speaking now, or the sample voice
  const karaoke: Progress = replay ?? (rec.state === 'recording' && live > 0 ? { done: live, current: -1, fraction: 0 } : sampleWord >= 0 ? { done: sampleWord, current: sampleWord, fraction: 0.6 } : NOTHING)
  const micProblem = rec.problem && t(`coach.mic.${rec.problem}` as Key)
  const sentence = target.trim().includes(' ')
  const a = result?.assessment
  const weak = a?.words.filter((w) => w.problem || w.said || w.score < 75) ?? []
  // the word whose details show under the sentence: the one tapped, else the weakest
  const shownWord = a ? (picked !== null ? a.words[picked] : [...a.words].sort((x, y) => x.score - y.score).find((w) => weak.includes(w))) : undefined

  return (
    <Modal title={t('coach.title')} onClose={onClose} width={560}>
      <div data-coach style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {url && <audio ref={audio} src={url} preload="auto" onEnded={stopReplay} style={{ display: 'none' }} />}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div data-coach-target style={{ fontSize: sentence ? 20 : 32, fontWeight: 500, overflowWrap: 'anywhere' }}><KaraokeText text={target} progress={karaoke} /></div>
          {ipa && <div data-coach-ipa style={{ fontSize: 18, color: 'var(--color-accent-ink)', fontFamily: 'var(--font-body)' }}>{ipa}</div>}
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><PronounceButtons word={target} onProgress={setSampleChar} /><span className="card-meta">{t('coach.listenFirst')}</span></div>
        </div>

        {!result && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '8px 0' }}>
            <button type="button" data-coach-mic aria-label={t(rec.state === 'recording' ? 'coach.stop' : 'coach.record')} aria-pressed={rec.state === 'recording'} disabled={scoring} onClick={rec.state === 'recording' ? rec.stop : rec.start} className={`micbtn ${rec.state === 'recording' ? 'on' : ''}`} style={{ width: 72, height: 72, fontSize: 30 }}>
              <i className={`ph ${rec.state === 'recording' ? 'ph-stop' : 'ph-microphone'}`} />
            </button>
            <div data-coach-state className="card-meta" role="status">
              {scoring ? t('coach.scoring') : rec.state === 'recording' ? t('coach.recording', { s: rec.seconds.toFixed(1), max: MAX_SECONDS }) : t('coach.record')}
            </div>
            {url && !scoring && !error && <button type="button" className="btn btn-ghost" data-coach-replay aria-pressed={!!replay} onClick={toggleReplay}><i className={`ph ${replay ? 'ph-stop' : 'ph-play'}`} />{t(replay ? 'coach.stopReplay' : 'coach.replay')}</button>}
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
              <span data-coach-score={a.overall}><Ring value={a.overall} size={88} stroke={9} color={band(a.overall)} label={t('coach.scoreIs', { n: a.overall })}><span style={{ fontFamily: 'var(--font-heading)', fontSize: 30 }}>{a.overall}</span></Ring></span>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                <div data-coach-summary style={{ fontSize: 14, lineHeight: 1.45 }}>{a.summary}</div>
                <div className="card-meta" data-coach-heard>{t('coach.heard')}: “{a.heard || '…'}”</div>
                <div className="card-meta" data-coach-best>{t('coach.best', { n: result.best, tries: result.tries })}</div>
              </div>
            </div>

            <div className="pron-panel">
              <div data-coach-words className="pron-words">
                {a.words.map((w, i) => (
                  <button key={i} type="button" className="pron-word" data-tone={tone(w.score)} data-coach-word={w.word} data-word-score={w.score} aria-pressed={shownWord === w} aria-label={`${w.word}: ${w.score}`} onClick={() => setPicked(i)}>{w.word}</button>
                ))}
              </div>
              <div className="pron-legend" aria-hidden><span data-tone="good">{t('pron.good')}</span><span data-tone="close">{t('pron.close')}</span><span data-tone="work">{t('pron.work')}</span></div>
            </div>

            {shownWord && (
              <div data-coach-problems className="pron-detail" data-tone={tone(shownWord.score)}>
                <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
                  <b style={{ fontSize: 20 }}>{shownWord.word}</b>
                  {shownWord.ipa && <span style={{ color: 'var(--color-accent-ink)' }}>{shownWord.ipa}</span>}
                  <span className={`tag tag-${{ good: 'ok', close: 'warn', work: 'bad' }[tone(shownWord.score)]}`} style={{ marginLeft: 'auto' }}>{shownWord.score}</span>
                </div>
                {shownWord.said && <div className="card-meta">{t('coach.said')}: “{shownWord.said}”</div>}
                {shownWord.problem && <div style={{ fontSize: 14 }}>{shownWord.problem}</div>}
                {shownWord.tip && <div style={{ fontSize: 14, color: 'var(--color-accent-ink)' }}><i className="ph ph-lightbulb" /> {shownWord.tip}</div>}
                <PronounceButtons word={shownWord.word} />
              </div>
            )}

            {a.sounds.length > 0 && (
              <div data-coach-sounds style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: 13, fontWeight: 500 }}>{t('coach.sounds')}</div>
                {a.sounds.map((s, i) => (
                  <div key={i} style={{ display: 'flex', gap: 10, alignItems: 'baseline', fontSize: 13 }}>
                    <span className="chip" style={{ fontSize: 15 }}>{s.ipa.replace(/\//g, '')}</span>
                    <span>{s.note}</span>
                  </div>
                ))}
              </div>
            )}
            {a.practice && <div data-coach-practice className="card-meta">{t('coach.next')}: {a.practice}</div>}

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {url && <button type="button" className="btn btn-secondary" data-coach-replay aria-pressed={!!replay} onClick={toggleReplay}><i className={`ph ${replay ? 'ph-stop' : 'ph-play'}`} />{t(replay ? 'coach.stopReplay' : 'coach.replay')}</button>}
              <button type="button" className="btn btn-primary" data-coach-again onClick={() => (setPicked(null), again())}><i className="ph ph-arrow-counter-clockwise" />{t('coach.again')}</button>
              <button type="button" className="btn btn-ghost" onClick={onClose}>{t('common.close')}</button>
            </div>
            <div className="card-meta" style={{ fontSize: 11 }}>{t('coach.aiNote')}</div>
          </div>
        )}
      </div>
    </Modal>
  )
}

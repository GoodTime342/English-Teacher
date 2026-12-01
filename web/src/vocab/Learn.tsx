import { useEffect, useMemo, useRef, useState } from 'react'
import type { Backend } from '../backend'
import { useI18n, type Key } from '../i18n'
import { englishUnder, meaningOf } from './meaning'
import PronounceButtons from '../audio/PronounceButtons'
import { gapExample, shuffled, splitExample, typedRight, WRONG_BEFORE_ANSWER, type Stage } from './learnStep'
import { hint } from './reviewQuestion'
import type { ReviewPrefs } from './reviewQueue'
import { speak } from '../audio/speech'
import type { VocabWord } from '../types'

/** The learning step: a new word is looked at first (skip it, learn it, or say you know it), then learned with two exercises (write the word
 *  once; fill the word in from its meaning), and only then does it enter the review levels. The words of one go are the first `prefs.newLimit`
 *  waiting (shuffled when "random" is on in the review settings). */
export default function Learn({ backend, prefs, onExit }: { backend: Backend; prefs: ReviewPrefs; onExit: () => void }) {
  const { t } = useI18n()
  const [words, setWords] = useState<VocabWord[] | null>(null)
  const [total, setTotal] = useState(0) // new words waiting when the step began
  const [done, setDone] = useState(0) // words finished (learned or known) in this go
  const [stage, setStage] = useState<Stage>('intro')
  const [typed, setTyped] = useState('')
  const [wrong, setWrong] = useState(0)
  const [more, setMore] = useState(false) // see an example in the recall exercise
  const [hinted, setHinted] = useState(false)
  const [error, setError] = useState<Key | null>(null)
  const [busy, setBusy] = useState(false)
  const [round, setRound] = useState(0) // a new go loads the next words
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let live = true
    backend.learnQueue(prefs.newLimit).then(
      (q) => { if (live) { setWords(prefs.random ? shuffled(q.words) : q.words); setTotal(q.total); setDone(0) } },
      () => { if (live) setWords([]) },
    )
    return () => { live = false }
  }, [backend, prefs.newLimit, prefs.random, round])

  const card = words?.[0]
  const reset = (to: Stage) => (setStage(to), setTyped(''), setWrong(0), setMore(false), setHinted(false), setError(null))
  const next = () => (setWords((w) => (w ?? []).slice(1)), reset('intro'))
  useEffect(() => { if (card && stage === 'intro' && prefs.autoSpeak) speak(card.word) }, [card?.id, stage]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (stage !== 'intro') input.current?.focus() }, [stage, card?.id])

  const size = useMemo(() => Math.min(prefs.newLimit, total), [prefs.newLimit, total])

  async function finish(known: boolean) {
    if (!card) return
    setBusy(true)
    setError(null)
    try {
      await backend.learnWord(card.id, known)
      setDone((n) => n + 1)
      next()
    } catch {
      setError('ln.errSave')
    } finally {
      setBusy(false)
    }
  }
  const check = () => {
    if (!card || !typed.trim()) return
    if (stage === 'copy') return !typedRight(typed, card.word) ? setError('ln.wrong') : meaningOf(card) || card.example ? reset('recall') : void finish(false) // nothing to recall it from: writing it once is the exercise
    if (typedRight(typed, card.word)) return void finish(false)
    setWrong((n) => n + 1)
    setTyped('')
    setError('ln.wrong')
  }
  const onKey = (e: React.KeyboardEvent) => { if (e.code === 'Enter') { e.preventDefault(); check() } }

  const header = (
    <div data-learn-header style={{ display: 'flex', alignItems: 'center', gap: 12, justifyContent: 'space-between' }}>
      <button type="button" className="btn btn-ghost" data-learn-exit aria-label={t('ln.exit')} onClick={onExit} style={{ padding: 8 }}><i className="ph ph-x" style={{ fontSize: 20 }} /></button>
      <strong data-learn-title style={{ fontSize: 15, textAlign: 'center' }}>{t('ln.title', { done, total: size })}</strong>
      <span style={{ width: 36 }} />
    </div>
  )

  if (!words) return <div data-learn>{header}<p className="card-meta">{t('common.loading')}</p></div>

  if (!card) {
    return (
      <div data-learn data-learn-finished style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 560 }}>
        {header}
        <div className="card elev-md" style={{ padding: 24, gap: 12 }}>
          <div style={{ fontSize: 20, fontWeight: 500 }}><i className="ph ph-check-circle" style={{ color: 'var(--color-accent)', marginRight: 8 }} />{t(done > 0 ? 'ln.finished' : 'ln.empty')}</div>
          {done > 0 && <div className="card-meta">{t('ln.finishedSub', { n: done })}</div>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {total > done && <button type="button" className="btn btn-primary" data-learn-more onClick={() => (setWords(null), setRound((r) => r + 1))}>{t('ln.keep', { n: total - done })}</button>}
            <button type="button" className="btn btn-secondary" data-learn-back onClick={onExit}>{t('ln.back')}</button>
          </div>
        </div>
      </div>
    )
  }

  const meaning = meaningOf(card)
  const split = splitExample(card.word, card.example)
  const example = card.example && (split ? <>“{split.before}<strong style={{ color: 'var(--color-accent)' }}>{split.token}</strong>{split.after}”</> : <>“{card.example}”</>)
  const alert = error && <div role="alert" data-learn-error style={{ color: 'var(--color-danger)', fontSize: 13 }}>{t(error)}</div>

  return (
    <div data-learn data-learn-stage={stage} data-learn-word={card.word} data-learn-id={card.id} style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 560 }}>
      {header}

      {stage === 'intro' && (
        <div className="card elev-md" style={{ padding: 22, gap: 12 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {card.level && <span className="tag tag-neutral">{card.level}</span>}
            <span className="tag tag-neutral">{card.pos}</span>
          </div>
          <div data-learn-word-text style={{ fontSize: 34, fontWeight: 500, letterSpacing: '-.02em' }}>{card.word}</div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            {card.phonetic && <span className="card-meta">{card.phonetic}</span>}
            <PronounceButtons word={card.word} />
          </div>
          {prefs.showImage && card.image && <img src={card.image} alt="" referrerPolicy="no-referrer" style={{ maxWidth: '100%', maxHeight: 220, objectFit: 'cover', borderRadius: 14, alignSelf: 'flex-start' }} />}
          <div style={{ fontSize: 17, lineHeight: 1.4 }}>{meaning || t('vocab.noDef')}</div>
          {prefs.showEnglish && englishUnder(card) && <div className="card-meta">{englishUnder(card)}</div>}
          {prefs.showExample && example && <div style={{ fontSize: 14, color: 'var(--color-accent-300)', lineHeight: 1.5 }}>{example}</div>}
          {alert}
        </div>
      )}

      {stage === 'copy' && (
        <div className="card elev-md" style={{ padding: 22, gap: 12 }}>
          <div style={{ fontSize: 16, fontWeight: 500 }}>{t('ln.copyTitle')}</div>
          <div className="card-meta">{t('ln.copySub')}</div>
          <div className="card" style={{ padding: 14, gap: 8, background: 'var(--color-neutral-900)' }}>
            <div style={{ fontSize: 15 }}>{meaning}</div>
            {example && <div style={{ fontSize: 14 }}>{example}</div>}
          </div>
          <div>{t('ln.answer')} <strong data-learn-answer style={{ fontSize: 24, color: 'var(--color-accent)' }}>{card.word}</strong></div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input ref={input} data-learn-input className="input" autoCapitalize="none" autoComplete="off" spellCheck={false} value={typed} placeholder={t('ln.copyPlaceholder')} aria-label={t('ln.copyTitle')} onChange={(e) => (setTyped(e.target.value), setError(null))} onKeyDown={onKey} style={{ flex: '1 1 220px' }} />
            <button type="button" className="btn btn-primary" data-learn-check disabled={!typed.trim()} onClick={check}>{t('ln.done')}</button>
          </div>
          {alert}
        </div>
      )}

      {stage === 'recall' && (
        <div className="card elev-md" style={{ padding: 22, gap: 12 }}>
          <div style={{ fontSize: 16, fontWeight: 500 }}>{t('ln.recallTitle')}</div>
          <div className="card" style={{ padding: 14, gap: 8, background: 'var(--color-neutral-900)' }}>
            <div data-learn-meaning style={{ fontSize: 16 }}>{meaning}</div>
            <div className="card-meta">{card.pos}</div>
          </div>
          {more && gapExample(card.word, card.example) && <div data-learn-example style={{ fontSize: 14, color: 'var(--color-accent-300)' }}>“{gapExample(card.word, card.example)}”</div>}
          {hinted && <div data-hint style={{ fontSize: 18, letterSpacing: '.08em', fontFamily: 'monospace' }}>{hint(card.word)}</div>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input ref={input} data-learn-input className="input" autoCapitalize="none" autoComplete="off" spellCheck={false} value={typed} placeholder={t('ln.yourAnswer')} aria-label={t('ln.recallTitle')} onChange={(e) => (setTyped(e.target.value), setError(null))} onKeyDown={onKey} style={{ flex: '1 1 220px' }} />
            <button type="button" className="btn btn-primary" data-learn-check disabled={busy || !typed.trim()} onClick={check}>{t('rev.check')}</button>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {!hinted && <button type="button" className="btn btn-ghost" data-learn-hint onClick={() => (setHinted(true), input.current?.focus())}><i className="ph ph-lightbulb" />{t('rev.hint')}</button>}
            {!more && gapExample(card.word, card.example) && <button type="button" className="btn btn-ghost" data-learn-more-info onClick={() => setMore(true)}>{t('ln.more')}</button>}
            {wrong >= WRONG_BEFORE_ANSWER && <button type="button" className="btn btn-secondary" data-learn-show onClick={() => reset('copy')}>{t('ln.showAnswer')}</button>}
          </div>
          {alert}
        </div>
      )}

      {stage === 'intro' && (
        <div data-learn-actions style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
          <button type="button" className="btn btn-secondary" data-learn-skip disabled={busy} onClick={next}><i className="ph ph-x" />{t('ln.skip')}</button>
          <button type="button" className="btn btn-primary" data-learn-start disabled={busy} onClick={() => reset('copy')}><i className="ph ph-target" />{t('ln.learn')}</button>
          <button type="button" className="btn btn-secondary" data-learn-know disabled={busy} onClick={() => void finish(true)} style={{ color: '#2e9e5b' }}><i className="ph ph-check" />{t('ln.know')}</button>
        </div>
      )}
    </div>
  )
}

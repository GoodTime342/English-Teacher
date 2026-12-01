import { useEffect, useMemo, useRef, useState } from 'react'
import type { Backend } from '../backend'
import { useI18n, type Key } from '../i18n'
import { englishUnder, meaningOf } from './meaning'
import PronounceButtons from '../audio/PronounceButtons'
import { gapExample, shuffled, splitExample, typedRight, WRONG_BEFORE_ANSWER } from './learnStep'
import { hint } from './reviewQuestion'
import type { ReviewPrefs } from './reviewQueue'
import { speak } from '../audio/speech'
import type { VocabWord } from '../types'

/** Words chosen before the exercises start: the learner goes through the new words one by one (skip or learn) until this many are chosen. */
export const LEARN_BATCH = 10
const KBD = { marginLeft: 8, padding: '0 6px', border: '1px solid currentColor', borderRadius: 6, fontSize: 12, opacity: 0.6, fontFamily: 'inherit' } as const
const CARD_HEIGHT = 400 // the word card is always this tall (longer ones scroll), so Skip and Learn stay where the pointer is

/** `choose`: look at a word and skip it or learn it. Then, for the whole batch at once: `copy` (write each word once), then `recall` (fill each
 *  word in from its meaning). `show` is the answer to a word that was not remembered: it is written once more, then the recall goes on. */
type Phase = 'choose' | 'copy' | 'recall' | 'show'

/** The learning step: new words are looked at one by one (skip or learn); once ten are chosen (or none are left) the chosen ones are written
 *  once each, then filled in each from its meaning, and only then do they enter the review levels. The words offered are the first
 *  `prefs.newLimit` waiting (shuffled when "random" is on in the review settings). */
export default function Learn({ backend, prefs, onExit }: { backend: Backend; prefs: ReviewPrefs; onExit: () => void }) {
  const { t } = useI18n()
  const [words, setWords] = useState<VocabWord[] | null>(null) // the new words still to look at
  const [total, setTotal] = useState(0) // new words waiting when the step began
  const [picked, setPicked] = useState<VocabWord[]>([]) // the words chosen with Learn
  const [phase, setPhase] = useState<Phase>('choose')
  const [at, setAt] = useState(0) // the chosen word the exercise is on
  const [done, setDone] = useState(0) // words learned in this go
  const [finished, setFinished] = useState(false)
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
      (q) => { if (live) { setWords(prefs.random ? shuffled(q.words) : q.words); setTotal(q.total); setPicked([]); setPhase('choose'); setAt(0); setDone(0); setFinished(false) } },
      () => { if (live) setWords([]) },
    )
    return () => { live = false }
  }, [backend, prefs.newLimit, prefs.random, round])

  // the words the recall exercise can ask about: those with a meaning or an example to go on
  const recallList = useMemo(() => picked.filter((w) => meaningOf(w) || w.example), [picked])
  const target = Math.min(LEARN_BATCH, prefs.newLimit, total)
  const card = phase === 'choose' ? words?.[0] : phase === 'copy' ? picked[at] : recallList[at]

  const clear = () => (setTyped(''), setWrong(0), setMore(false), setHinted(false), setError(null))
  useEffect(() => { if (phase === 'choose' && card && prefs.autoSpeak) speak(card.word) }, [card?.id, phase]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (phase !== 'choose') input.current?.focus() }, [phase, at])
  // Left arrow skips the word, right arrow learns it (not while typing, and a held key does not run through the words)
  useEffect(() => {
    if (phase !== 'choose' || !card) return
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.repeat || ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return
      const t = ev.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
      if (ev.code === 'ArrowLeft') { ev.preventDefault(); skip() }
      else if (ev.code === 'ArrowRight') { ev.preventDefault(); learn() }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }) // runs again after each render: skip() and learn() use the latest words

  function startExercises(list: VocabWord[]) {
    clear()
    if (!list.length) return setFinished(true)
    setPicked(list)
    setAt(0)
    setPhase('copy')
  }
  function skip() {
    const rest = (words ?? []).slice(1)
    setWords(rest)
    if (!rest.length) startExercises(picked)
  }
  function learn() {
    if (!words?.length) return
    const list = [...picked, words[0]]
    const rest = words.slice(1)
    setWords(rest)
    setPicked(list)
    if (list.length >= target || !rest.length) startExercises(list)
  }
  async function finish() {
    setBusy(true)
    setError(null)
    try {
      await Promise.all(picked.map((w) => backend.learnWord(w.id, false)))
      setDone(picked.length)
      setFinished(true)
    } catch {
      setError('ln.errSave')
    } finally {
      setBusy(false)
    }
  }
  const toRecall = () => (recallList.length ? (clear(), setAt(0), setPhase('recall')) : void finish()) // nothing to recall them from: writing them once was the exercise
  const check = () => {
    if (!card || !typed.trim() || busy) return
    const right = typedRight(typed, card.word)
    if (phase === 'copy') {
      if (!right) return setError('ln.wrong')
      return at + 1 < picked.length ? (clear(), setAt(at + 1)) : toRecall()
    }
    if (phase === 'show') return right ? (clear(), setPhase('recall')) : setError('ln.wrong')
    if (right) return at + 1 < recallList.length ? (clear(), setAt(at + 1)) : void finish()
    setWrong((n) => n + 1)
    setTyped('')
    setError('ln.wrong')
  }
  const onKey = (e: React.KeyboardEvent) => { if (e.code === 'Enter') { e.preventDefault(); check() } }

  const title =
    phase === 'choose' ? t('ln.title', { done: picked.length, total: target })
    : phase === 'copy' ? t('ln.stepCopy', { n: at + 1, total: picked.length })
    : t('ln.stepRecall', { n: at + 1, total: recallList.length })
  const header = (
    <div data-learn-header style={{ display: 'flex', alignItems: 'center', gap: 12, justifyContent: 'space-between' }}>
      <button type="button" className="btn btn-ghost" data-learn-exit aria-label={t('ln.exit')} onClick={onExit} style={{ padding: 8 }}><i className="ph ph-x" style={{ fontSize: 20 }} /></button>
      <strong data-learn-title style={{ fontSize: 15, textAlign: 'center' }}>{title}</strong>
      <span style={{ width: 36 }} />
    </div>
  )

  if (!words) return <div data-learn>{header}<p className="card-meta">{t('common.loading')}</p></div>

  if (finished || !card) {
    return (
      <div data-learn data-learn-finished style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 560 }}>
        {header}
        <div className="card elev-md" style={{ padding: 24, gap: 12 }}>
          <div style={{ fontSize: 20, fontWeight: 500 }}><i className="ph ph-check-circle" style={{ color: 'var(--color-accent)', marginRight: 8 }} />{t(done > 0 ? 'ln.finished' : 'ln.empty')}</div>
          {done > 0 && <div className="card-meta">{t('ln.finishedSub', { n: done })}</div>}
          {error && <div role="alert" data-learn-error style={{ color: 'var(--color-danger)', fontSize: 13 }}>{t(error)}</div>}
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
    <div data-learn data-learn-stage={phase} data-learn-word={card.word} data-learn-id={card.id} style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 560 }}>
      {header}

      {phase === 'choose' && (
        <div className="card elev-md" data-learn-card style={{ padding: 22, gap: 12, height: CARD_HEIGHT, overflowY: 'auto' }}>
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
        </div>
      )}

      {(phase === 'copy' || phase === 'show') && (
        <div className="card elev-md" style={{ padding: 22, gap: 12 }}>
          <div style={{ fontSize: 16, fontWeight: 500 }}>{t('ln.copyTitle')}</div>
          <div className="card-meta">{t('ln.copySub')}</div>
          <div className="card" style={{ padding: 14, gap: 8, background: 'var(--color-neutral-900)' }}>
            <div style={{ fontSize: 15 }}>{meaning}</div>
            {example && <div style={{ fontSize: 14 }}>{example}</div>}
          </div>
          <div>{t('ln.answer')} <strong data-learn-answer style={{ fontSize: 24, color: 'var(--color-accent)' }}>{card.word}</strong></div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input ref={input} data-learn-input className="input" autoCapitalize="none" autoComplete="off" spellCheck={false} value={typed} placeholder={t('ln.copyPlaceholder')} aria-label={t('ln.copyTitle')} onChange={(e) => (setTyped(e.target.value), setError(null))} onKeyDown={onKey} style={{ flex: 1, minWidth: 160 }} />
            <button type="button" className="btn btn-primary" data-learn-check disabled={!typed.trim()} onClick={check}>{t('ln.done')}</button>
          </div>
          {alert}
        </div>
      )}

      {phase === 'recall' && (
        <div className="card elev-md" style={{ padding: 22, gap: 12 }}>
          <div style={{ fontSize: 16, fontWeight: 500 }}>{t('ln.recallTitle')}</div>
          <div className="card" style={{ padding: 14, gap: 8, background: 'var(--color-neutral-900)' }}>
            <div data-learn-meaning style={{ fontSize: 16 }}>{meaning}</div>
            <div className="card-meta">{card.pos}</div>
          </div>
          {more && gapExample(card.word, card.example) && <div data-learn-example style={{ fontSize: 14, color: 'var(--color-accent-300)' }}>“{gapExample(card.word, card.example)}”</div>}
          {hinted && <div data-hint style={{ fontSize: 18, letterSpacing: '.08em', fontFamily: 'monospace' }}>{hint(card.word)}</div>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input ref={input} data-learn-input className="input" autoCapitalize="none" autoComplete="off" spellCheck={false} value={typed} placeholder={t('ln.yourAnswer')} aria-label={t('ln.recallTitle')} onChange={(e) => (setTyped(e.target.value), setError(null))} onKeyDown={onKey} style={{ flex: 1, minWidth: 160 }} />
            <button type="button" className="btn btn-primary" data-learn-check disabled={busy || !typed.trim()} onClick={check}>{t('rev.check')}</button>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {!hinted && <button type="button" className="btn btn-ghost" data-learn-hint onClick={() => (setHinted(true), input.current?.focus())}><i className="ph ph-lightbulb" />{t('rev.hint')}</button>}
            {!more && gapExample(card.word, card.example) && <button type="button" className="btn btn-ghost" data-learn-more-info onClick={() => setMore(true)}>{t('ln.more')}</button>}
            {wrong >= WRONG_BEFORE_ANSWER && <button type="button" className="btn btn-secondary" data-learn-show onClick={() => (clear(), setPhase('show'))}>{t('ln.showAnswer')}</button>}
          </div>
          {alert}
        </div>
      )}

      {phase === 'choose' && (
        <div data-learn-actions style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <button type="button" className="btn btn-secondary" data-learn-skip onClick={skip}><i className="ph ph-x" />{t('ln.skip')}<kbd aria-hidden style={KBD}>←</kbd></button>
          <button type="button" className="btn btn-primary" data-learn-start onClick={learn}><i className="ph ph-target" />{t('ln.learn')}<kbd aria-hidden style={KBD}>→</kbd></button>
        </div>
      )}
    </div>
  )
}

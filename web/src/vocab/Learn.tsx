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
import StudyTop from './StudyTop'

/** Words chosen before the exercises start: the learner goes through the new words one by one (skip or learn) until this many are chosen. */
export const LEARN_BATCH = 10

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
  // how far along: words chosen, then words written, then words filled in
  const [stepDone, stepTotal] = finished || !card ? [1, 1] : phase === 'choose' ? [picked.length, target] : phase === 'copy' ? [at, picked.length] : [at, recallList.length]
  const header = (
    <div data-learn-header style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <StudyTop green done={stepDone} total={Math.max(1, stepTotal)} label={title} exitLabel={t('ln.exit')} onExit={onExit} exitAttrs={{ 'data-learn-exit': true }} />
      <p className="study-step" data-learn-title>{title}</p>
    </div>
  )

  if (!words) return <div data-learn className="study">{header}<p className="study-note">{t('common.loading')}</p></div>

  if (finished || !card) {
    return (
      <div data-learn data-learn-finished className="study">
        {header}
        <div className="study-card centre">
          <i className="ph-fill ph-check-circle" aria-hidden style={{ fontSize: 56, color: 'var(--color-ok)' }} />
          <h2 style={{ margin: 0, fontSize: 30 }}>{t(done > 0 ? 'ln.finished' : 'ln.empty')}</h2>
          {done > 0 && <div className="study-sub">{t('ln.finishedSub', { n: done })}</div>}
          {error && <div role="alert" data-learn-error className="study-alert">{t(error)}</div>}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
            {total > done && <button type="button" className="btn btn-primary btn-lg" data-learn-more onClick={() => (setWords(null), setRound((r) => r + 1))}>{t('ln.keep', { n: total - done })}</button>}
            <button type="button" className="btn btn-secondary btn-lg" data-learn-back onClick={onExit}>{t('ln.back')}</button>
          </div>
        </div>
      </div>
    )
  }

  const meaning = meaningOf(card)
  const split = splitExample(card.word, card.example)
  const example = card.example && (split ? <>“{split.before}<strong>{split.token}</strong>{split.after}”</> : <>“{card.example}”</>)
  const alert = error && <div role="alert" data-learn-error className="study-alert">{t(error)}</div>
  const typing = (placeholder: string, label: string, button: string, disabled: boolean) => (
    <div className="study-type">
      <input ref={input} data-learn-input className="input" autoCapitalize="none" autoComplete="off" spellCheck={false} value={typed} placeholder={placeholder} aria-label={label} onChange={(e) => (setTyped(e.target.value), setError(null))} onKeyDown={onKey} />
      <button type="button" className="btn btn-primary" data-learn-check disabled={disabled} onClick={check}>{button}</button>
    </div>
  )

  return (
    <div data-learn data-learn-stage={phase} data-learn-word={card.word} data-learn-id={card.id} className="study">
      {header}

      {phase === 'choose' && (
        <section className="study-card learn-card" data-learn-card aria-label={card.word}>
          {prefs.showImage && card.image && <div className="learn-media"><img src={card.image} alt="" referrerPolicy="no-referrer" /></div>}
          <div className="learn-body">
            <div className="study-chips">
              {card.level && <span className="study-chip dark">{card.level}</span>}
              {card.pos && <span className="study-chip">{card.pos}</span>}
            </div>
            <div data-learn-word-text className="study-word">{card.word}</div>
            <div className="study-sound">
              {card.phonetic && <span className="study-ipa">{card.phonetic}</span>}
              <PronounceButtons word={card.word} />
            </div>
            <div className="study-meaning">{meaning || t('vocab.noDef')}</div>
            {prefs.showEnglish && englishUnder(card) && <div className="study-sub">{englishUnder(card)}</div>}
            {prefs.showExample && example && <div className="study-example">{example}</div>}
          </div>
        </section>
      )}

      {(phase === 'copy' || phase === 'show') && (
        <section className="study-card centre">
          <span className="study-kicker">{t('ln.copyTitle')}</span>
          <div className="study-sub" style={{ fontSize: 15 }}>{t('ln.copySub')}</div>
          <div className="study-clue">
            <div className="study-meaning">{meaning}</div>
            {example && <div style={{ fontSize: 15, color: 'var(--color-accent-ink)' }}>{example}</div>}
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
            <span className="study-sub" style={{ fontSize: 15 }}>{t('ln.answer')}</span>
            <strong data-learn-answer className="study-word md" style={{ color: 'var(--color-accent)' }}>{card.word}</strong>
          </div>
          {typing(t('ln.copyPlaceholder'), t('ln.copyTitle'), t('ln.done'), !typed.trim())}
          {alert}
        </section>
      )}

      {phase === 'recall' && (
        <section className="study-card centre">
          <span className="study-kicker">{t('ln.recallTitle')}</span>
          <div className="study-clue">
            <div data-learn-meaning className="study-meaning">{meaning}</div>
            {card.pos && <div className="study-sub" style={{ fontSize: 14 }}>{card.pos}</div>}
          </div>
          {more && gapExample(card.word, card.example) && <div data-learn-example className="study-example" style={{ alignSelf: 'stretch' }}>“{gapExample(card.word, card.example)}”</div>}
          {hinted && <div data-hint className="study-hint">{hint(card.word)}</div>}
          {typing(t('ln.yourAnswer'), t('ln.recallTitle'), t('rev.check'), busy || !typed.trim())}
          <div className="study-tools">
            {!hinted && <button type="button" className="btn btn-ghost" data-learn-hint onClick={() => (setHinted(true), input.current?.focus())}><i className="ph ph-lightbulb" />{t('rev.hint')}</button>}
            {!more && gapExample(card.word, card.example) && <button type="button" className="btn btn-ghost" data-learn-more-info onClick={() => setMore(true)}>{t('ln.more')}</button>}
            {wrong >= WRONG_BEFORE_ANSWER && <button type="button" className="btn btn-secondary" data-learn-show onClick={() => (clear(), setPhase('show'))}>{t('ln.showAnswer')}</button>}
          </div>
          {alert}
        </section>
      )}

      {phase === 'choose' && (
        <>
          <div data-learn-actions className="study-actions">
            <button type="button" className="btn btn-secondary" data-learn-skip onClick={skip}>{t('ln.skip')}<kbd aria-hidden className="study-kbd">←</kbd></button>
            <button type="button" className="btn btn-primary" data-learn-start onClick={learn}>{t('ln.learn')}<kbd aria-hidden className="study-kbd">→</kbd></button>
          </div>
          <p className="study-note">{t('study2.learnNote')}</p>
        </>
      )}
    </div>
  )
}

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useI18n } from '../i18n'
import { englishUnder, meaningOf } from './meaning'
import PronounceButtons from '../audio/PronounceButtons'
import { checkTyped, gradeFor, hint, questionFor, type Mode } from './reviewQuestion'
import { DEFAULT_PREFS, type ReviewPrefs } from './reviewQueue'
import { speak } from '../audio/speech'
import type { Grade } from './srs'
import type { VocabWord } from '../types'
import './study.css'

/** One review of a word: the learner proves they remember it (pick the meaning of the word, or type the word from its meaning) and the
 *  answer is the grade: right moves the word up a level, wrong brings it back soon. A word with no meaning to ask about is shown and
 *  the learner says whether they remembered it. `onAnswer` is told the grade at once; `onNext` when they move on. `head`: what the page shows
 *  on top of the question card (the word's level and memory steps, its picture). */
export default function ReviewCard({ card, pool, mode, busy, prefs = DEFAULT_PREFS, head, onAnswer, onNext }: { card: VocabWord; pool: VocabWord[]; mode: Mode; busy: boolean; prefs?: ReviewPrefs; head?: ReactNode; onAnswer: (g: Grade) => void; onNext: () => void }) {
  const { t } = useI18n()
  // asked once for this word: its level changes when the answer is graded, and the question must not change under the learner
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const q = useMemo(() => questionFor(card, pool, mode, card.srs_level ?? 0), [card.id, mode])
  // read the word aloud as its card shows (never when the question is to type it: that would give the answer away)
  useEffect(() => {
    if (prefs.autoSpeak && q.kind !== 'type') speak(card.word)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card.id])
  const [picked, setPicked] = useState<number | null>(null)
  const [typed, setTyped] = useState('')
  const [hinted, setHinted] = useState(false)
  const [shown, setShown] = useState(false) // a word with no meaning: its answer is shown
  const [result, setResult] = useState<{ correct: boolean; close?: boolean } | null>(null)
  const input = useRef<HTMLInputElement>(null)

  const answer = (correct: boolean, close = false) => {
    setResult({ correct, close })
    onAnswer(gradeFor(correct, hinted))
  }
  const check = () => {
    if (q.kind !== 'type' || result || !typed.trim()) return
    const r = checkTyped(typed, q.word)
    answer(r !== 'wrong', r === 'close')
  }
  const sound = (
    <div className="study-sound">
      {card.phonetic && <span className="study-ipa">{card.phonetic}</span>}
      <PronounceButtons word={card.word} />
    </div>
  )
  // the answer in full; `bare` leaves out the word line when the card already shows the word in big letters
  const revealOf = (bare: boolean) => (
    <div data-answer className="study-reveal">
      {!bare && (
        <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
          <span className="w">{card.word}</span>
          {card.phonetic && <span className="study-ipa" style={{ fontSize: 14 }}>{card.phonetic}</span>}
          <PronounceButtons word={card.word} />
        </div>
      )}
      <div style={{ fontSize: 16 }}>{meaningOf(card) || t('vocab.noDef')}</div>
      {prefs.showEnglish && englishUnder(card) && <div style={{ fontSize: 13, color: 'var(--color-muted)' }}>{englishUnder(card)}</div>}
      {prefs.showExample && card.example && <div style={{ fontSize: 14, color: 'var(--color-accent-ink)' }}>“{card.example}”</div>}
    </div>
  )
  const reveal = revealOf(false)
  // the verdict, in a bar under the question with the button that moves on
  const verdict = result && (
    <div className={`study-verdict${result.correct ? '' : ' bad'}`}>
      <div className="msg" role="status" data-result={result.correct ? 'right' : 'wrong'}>
        <b>{result.correct ? (result.close ? t('rev.close', { word: card.word }) : t('rev.right')) : t('rev.wrong')}</b>
        {q.kind === 'type' && (!result.correct || result.close) && typed && <span data-typed>{t('rev.youTyped', { typed })}</span>}
      </div>
      <button type="button" className="btn" data-next autoFocus onClick={onNext}>{t('rev.next')}<i className="ph ph-arrow-right" aria-hidden /></button>
    </div>
  )

  if (q.kind === 'choice') {
    return (
      <div data-review="choice" data-review-id={card.id} className="study" style={{ maxWidth: 'none' }}>
        <section className="study-card centre">
          {head}
          <span className="study-kicker">{t('rev.pickMeaning')}</span>
          <span data-review-word className="study-word">{card.word}</span>
          {sound}
        </section>
        <div className="study-options" role="group" aria-label={t('rev.pickMeaning')}>
          {q.options.map((o, i) => {
            const done = picked !== null
            const cls = done ? (i === q.answer ? ' correct' : i === picked ? ' wrong' : ' dim') : ''
            return (
              <button key={i} type="button" className={`study-option${cls}`} data-option={i} data-correct={i === q.answer} disabled={done || busy} onClick={() => { setPicked(i); answer(i === q.answer) }}>
                <span className="mark" aria-hidden>{done && i === q.answer ? <i className="ph ph-check" /> : done && i === picked ? <i className="ph ph-x" /> : <i className="ph ph-circle" style={{ opacity: 0.35 }} />}</span>
                <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{o}</span>
              </button>
            )
          })}
        </div>
        {verdict}
        {result && !result.correct && revealOf(true)}
      </div>
    )
  }

  if (q.kind === 'type') {
    return (
      <div data-review="type" data-review-id={card.id} className="study" style={{ maxWidth: 'none' }}>
        <section className="study-card centre">
          {head}
          <span className="study-kicker">{t('rev.typeWord')}{q.pos ? ` · ${q.pos}` : ''}</span>
          <div className="study-clue" style={{ textAlign: 'center' }}>
            <div data-review-meaning className="study-meaning" style={{ fontSize: 20 }}>{q.definition}</div>
            {q.masked && <div style={{ fontSize: 15, color: 'var(--color-accent-ink)' }}>“{q.masked}”</div>}
          </div>
          {hinted && <div data-hint className="study-hint">{hint(q.word)}</div>}
          {!result ? (
            <>
              <div className="study-type">
                <input ref={input} data-type-input className="input" autoFocus autoCapitalize="none" autoComplete="off" spellCheck={false} value={typed} placeholder={t('rev.placeholder', { n: q.letters })} aria-label={t('rev.typeWord')} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.code === 'Enter') { e.preventDefault(); check() } }} />
                <button className="btn btn-primary" data-check disabled={busy || !typed.trim()} onClick={check}>{t('rev.check')}</button>
              </div>
              <div className="study-tools">
                {!hinted && <button className="btn btn-ghost" data-hint-btn onClick={() => { setHinted(true); input.current?.focus() }}><i className="ph ph-lightbulb" />{t('rev.hint')}</button>}
                <button className="btn btn-ghost" data-dont-know disabled={busy} onClick={() => answer(false)}>{t('rev.dontKnow')}</button>
              </div>
            </>
          ) : reveal}
        </section>
        {verdict}
      </div>
    )
  }

  return (
    <div data-review="self" data-review-id={card.id} className="study" style={{ maxWidth: 'none' }}>
      <section className="study-card centre">
        {head}
        <span className="study-kicker">{t('rev.noMeaning')}</span>
        <span data-review-word className="study-word">{card.word}</span>
        {sound}
        {!shown ? <button className="btn btn-primary btn-lg" data-show onClick={() => setShown(true)}>{t('vocab.show')}</button> : revealOf(true)}
      </section>
      {shown && !result && (
        <div className="study-actions">
          <button className="btn btn-secondary" data-self="again" disabled={busy} onClick={() => answer(false)}>{t('srs.again')}</button>
          <button className="btn btn-primary" data-self="good" disabled={busy} onClick={() => answer(true)}>{t('srs.good')}</button>
        </div>
      )}
      {verdict}
    </div>
  )
}

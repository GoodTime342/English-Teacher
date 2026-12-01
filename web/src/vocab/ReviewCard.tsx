import { useEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '../i18n'
import { englishUnder, meaningOf } from './meaning'
import PronounceButtons from '../audio/PronounceButtons'
import { checkTyped, gradeFor, hint, questionFor, type Mode } from './reviewQuestion'
import { DEFAULT_PREFS, type ReviewPrefs } from './reviewQueue'
import { speak } from '../audio/speech'
import type { Grade } from './srs'
import type { VocabWord } from '../types'

/** One review of a word: the learner proves they remember it (pick the meaning of the word, or type the word from its meaning) and the
 *  answer is the grade: right moves the word up a level, wrong brings it back soon. A word with no meaning to ask about is shown and
 *  the learner says whether they remembered it. `onAnswer` is told the grade at once; `onNext` when they move on. */
export default function ReviewCard({ card, pool, mode, busy, prefs = DEFAULT_PREFS, onAnswer, onNext }: { card: VocabWord; pool: VocabWord[]; mode: Mode; busy: boolean; prefs?: ReviewPrefs; onAnswer: (g: Grade) => void; onNext: () => void }) {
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
  const reveal = (
    <div data-answer style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <span style={{ fontSize: 28, fontWeight: 500, letterSpacing: '-.02em' }}>{card.word}</span>
        {card.phonetic && <span style={{ fontSize: 13, color: 'var(--color-neutral-400)' }}>{card.phonetic}</span>}
        <PronounceButtons word={card.word} />
      </div>
      <div style={{ fontSize: 15 }}>{meaningOf(card) || t('vocab.noDef')}</div>
      {prefs.showEnglish && englishUnder(card) && <div style={{ fontSize: 12, color: 'var(--color-neutral-400)' }}>{englishUnder(card)}</div>}
      {prefs.showExample && card.example && <div style={{ fontSize: 13, color: 'var(--color-accent-300)' }}>“{card.example}”</div>}
    </div>
  )
  const verdict = result && (
    <div role="status" data-result={result.correct ? 'right' : 'wrong'} style={{ fontSize: 15, fontWeight: 500, color: result.correct ? '#2e9e5b' : 'var(--color-danger)' }}>
      {result.correct ? (result.close ? t('rev.close', { word: card.word }) : t('rev.right')) : t('rev.wrong')}
    </div>
  )
  const next = <button className="btn btn-primary" data-next autoFocus onClick={onNext} style={{ alignSelf: 'flex-start' }}>{t('rev.next')}</button>

  if (q.kind === 'choice') {
    return (
      <div data-review="choice" data-review-id={card.id} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
          <span data-review-word style={{ fontSize: 36, fontWeight: 500, letterSpacing: '-.02em' }}>{card.word}</span>
          {card.phonetic && <span style={{ fontSize: 13, color: 'var(--color-neutral-400)' }}>{card.phonetic}</span>}
          <PronounceButtons word={card.word} />
        </div>
        <div className="card-meta">{t('rev.pickMeaning')}</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {q.options.map((o, i) => {
            const done = picked !== null
            const cls = done ? (i === q.answer ? ' correct' : i === picked ? ' wrong' : ' dim') : ''
            return <button key={i} type="button" className={`card option${cls}`} data-option={i} data-correct={i === q.answer} disabled={done || busy} onClick={() => { setPicked(i); answer(i === q.answer) }} style={{ textAlign: 'left', fontSize: 14 }}>{o}</button>
          })}
        </div>
        {result && <>{verdict}{!result.correct && reveal}{next}</>}
      </div>
    )
  }

  if (q.kind === 'type') {
    return (
      <div data-review="type" data-review-id={card.id} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="card-meta">{t('rev.typeWord')}{q.pos ? ` · ${q.pos}` : ''}</div>
        <div data-review-meaning style={{ fontSize: 18, lineHeight: 1.4 }}>{q.definition}</div>
        {q.masked && <div style={{ fontSize: 13, color: 'var(--color-accent-300)' }}>“{q.masked}”</div>}
        {hinted && <div data-hint style={{ fontSize: 18, letterSpacing: '.08em', fontFamily: 'monospace' }}>{hint(q.word)}</div>}
        {!result ? (
          <>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input ref={input} data-type-input className="input" autoFocus autoCapitalize="none" autoComplete="off" spellCheck={false} value={typed} placeholder={t('rev.placeholder', { n: q.letters })} aria-label={t('rev.typeWord')} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.code === 'Enter') { e.preventDefault(); check() } }} style={{ flex: '1 1 200px', maxWidth: 300 }} />
              <button className="btn btn-primary" data-check disabled={busy || !typed.trim()} onClick={check}>{t('rev.check')}</button>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              {!hinted && <button className="btn btn-ghost" data-hint-btn onClick={() => { setHinted(true); input.current?.focus() }}><i className="ph ph-lightbulb" />{t('rev.hint')}</button>}
              <button className="btn btn-ghost" data-dont-know disabled={busy} onClick={() => answer(false)}>{t('rev.dontKnow')}</button>
            </div>
          </>
        ) : (
          <>{verdict}{(!result.correct || result.close) && <div data-typed style={{ fontSize: 13, color: 'var(--color-neutral-400)' }}>{typed ? t('rev.youTyped', { typed }) : ''}</div>}{reveal}{next}</>
        )}
      </div>
    )
  }

  return (
    <div data-review="self" data-review-id={card.id} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <span data-review-word style={{ fontSize: 36, fontWeight: 500, letterSpacing: '-.02em' }}>{card.word}</span>
        {card.phonetic && <span style={{ fontSize: 13, color: 'var(--color-neutral-400)' }}>{card.phonetic}</span>}
        <PronounceButtons word={card.word} />
      </div>
      <div className="card-meta">{t('rev.noMeaning')}</div>
      {!shown ? <button className="btn btn-primary" data-show onClick={() => setShown(true)} style={{ alignSelf: 'flex-start' }}>{t('vocab.show')}</button> : !result ? (
        <>
          {reveal}
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-secondary" data-self="again" disabled={busy} onClick={() => answer(false)}>{t('srs.again')}</button>
            <button className="btn btn-primary" data-self="good" disabled={busy} onClick={() => answer(true)}>{t('srs.good')}</button>
          </div>
        </>
      ) : <>{verdict}{next}</>}
    </div>
  )
}

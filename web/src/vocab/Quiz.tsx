import { useEffect, useState } from 'react'
import type { Backend } from '../backend'
import { useI18n } from '../i18n'
import { buildQuiz, canQuiz, checkFill, correctText, type FillQ, type Question } from './quizEngine'
import { speak, supported } from '../audio/speech'
import type { VocabWord } from '../types'
import StudyTop from './StudyTop'

const QUIZ_LENGTH = 10
type Result = { q: Question; correct: boolean }

type Props = { backend: Backend; words: VocabWord[]; onReviewed: (w: VocabWord) => void; onExit: () => void }

/** A short quiz over the learner's own words. Every answer is also a spaced-repetition review. */
export default function Quiz({ backend, words, onReviewed, onExit }: Props) {
  const { t } = useI18n()
  const [questions, setQuestions] = useState<Question[] | null>(null)
  const [i, setI] = useState(0)
  const [results, setResults] = useState<Result[]>([])
  const [picked, setPicked] = useState<number | null>(null)
  const [typed, setTyped] = useState('')
  const [answered, setAnswered] = useState<boolean | null>(null) // null while the question is open, then right or wrong

  const q = questions?.[i]
  const finished = questions !== null && i >= questions.length

  // A listening question plays its word as soon as it appears.
  useEffect(() => {
    if (q?.kind === 'listen' && answered === null) speak(q.word)
  }, [q, answered])

  function begin() {
    setQuestions(buildQuiz(words, { count: QUIZ_LENGTH, canSpeak: supported() }))
    setI(0)
    setResults([])
    reset()
  }
  function reset() {
    setPicked(null)
    setTyped('')
    setAnswered(null)
  }
  function record(correct: boolean) {
    if (!q || answered !== null) return
    setAnswered(correct)
    setResults((r) => [...r, { q, correct }])
    // right answers count as a review, wrong ones come back soon; a failed save must not interrupt the quiz
    backend.reviewWord(q.id, correct ? 'good' : 'again').then(onReviewed, () => undefined)
  }
  const choose = (idx: number) => {
    if (q && q.kind !== 'fill' && answered === null) {
      setPicked(idx)
      record(idx === q.answer)
    }
  }
  const next = () => (setI(i + 1), reset())

  const shell = (children: React.ReactNode, kind?: string) => (
    <div className="study" data-quiz={kind} style={{ margin: 0 }}>{children}</div>
  )

  // ---- start
  if (!questions) {
    return shell(
      <section className="study-card">
        <span className="study-kicker">{t('quiz.title')}</span>
        {canQuiz(words) ? (
          <div><button className="btn btn-primary btn-lg" onClick={begin}><i className="ph-fill ph-play" />{t('quiz.start')}</button></div>
        ) : (
          <p style={{ margin: 0, color: 'var(--color-text-2)' }}>{t('quiz.needMore')}</p>
        )}
      </section>,
    )
  }

  // ---- nothing could be built
  if (questions.length === 0) {
    return shell(
      <section className="study-card">
        <p style={{ margin: 0, color: 'var(--color-text-2)' }}>{t('quiz.needMore')}</p>
        <div><button className="btn btn-secondary" onClick={onExit}>{t('quiz.backToCards')}</button></div>
      </section>,
    )
  }

  // ---- results
  if (finished) {
    const score = results.filter((r) => r.correct).length
    const pct = score / questions.length
    const missed = results.filter((r) => !r.correct)
    return shell(
      <section className="study-card">
        <div>
          <span className="study-kicker">{t('quiz.title')}</span>
          <h2 style={{ margin: '6px 0 0', fontSize: 34 }}>{t('quiz.result', { score, total: questions.length })}</h2>
          <p style={{ margin: '8px 0 0', color: 'var(--color-text-2)' }}>{t(pct >= 0.8 ? 'quiz.great' : pct >= 0.5 ? 'quiz.good' : 'quiz.keep')}</p>
        </div>
        <div className="bar" role="progressbar" aria-label={t('quiz.result', { score, total: questions.length })} aria-valuemin={0} aria-valuemax={questions.length} aria-valuenow={score} style={{ height: 10 }}><span style={{ width: `${Math.round(pct * 100)}%` }} /></div>
        <div>
          <h6 style={{ margin: '0 0 8px' }}>{t('quiz.missed')}</h6>
          {missed.length === 0 && <div style={{ fontSize: 15 }}>{t('quiz.noneMissed')}</div>}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {missed.map(({ q: m }) => (
              <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '12px 16px', borderRadius: 18, background: 'var(--color-panel)' }}>
                <div style={{ minWidth: 0 }}>
                  <b style={{ fontWeight: 700, fontSize: 16 }}>{m.word}</b>
                  <div style={{ fontSize: 14, color: 'var(--color-text-2)' }}>{m.definition || m.example}</div>
                </div>
                <button className="btn btn-secondary btn-sm" aria-label={t('vocab.hear')} onClick={() => speak(m.word)}><i className="ph ph-speaker-high" /></button>
              </div>
            ))}
          </div>
        </div>
        <p className="card-meta" style={{ margin: 0 }}>{t('quiz.srsNote')}</p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn btn-primary btn-lg" onClick={begin}>{t('quiz.again')}</button>
          <button className="btn btn-secondary btn-lg" onClick={onExit}>{t('quiz.backToCards')}</button>
        </div>
      </section>,
    )
  }

  // ---- a question
  const question = q!
  const total = questions.length
  const isLast = i === total - 1
  // What to show under the verdict. A meaning question already shows its word and its definition is the answer, so only the example is new.
  const detail = [question.kind === 'meaning' ? '' : `${question.word}${question.definition ? ` · ${question.definition}` : ''}`, question.example && `“${question.example}”`].filter(Boolean).join(' — ')
  const options = question.kind === 'fill' ? [] : question.options
  const answerIdx = question.kind === 'fill' ? -1 : question.answer // fill questions have no options
  const optionClass = (idx: number) => {
    if (answered === null) return 'study-option'
    if (idx === answerIdx) return 'study-option correct'
    return idx === picked ? 'study-option wrong' : 'study-option dim'
  }
  const fill = question as FillQ

  return shell(
    <>
      <StudyTop done={i + (answered === null ? 0 : 1)} total={total} label={t('quiz.progress', { n: i + 1, total })} exitLabel={t('quiz.exit')} onExit={onExit} />

      <section className="study-card centre">
        {question.kind === 'meaning' && (
          <>
            <span className="study-kicker">{t('quiz.qMeaning')}</span>
            <span data-quiz-word className="study-word">{question.word}</span>
            <div className="study-sound">
              {question.phonetic && <span className="study-ipa">{question.phonetic}</span>}
              <button className="btn btn-secondary btn-sm" aria-label={t('vocab.hear')} onClick={() => speak(question.word)}><i className="ph ph-speaker-high" /></button>
            </div>
          </>
        )}

        {question.kind === 'listen' && (
          <>
            <span className="study-kicker">{t('quiz.qListen')}</span>
            <button type="button" className="study-play" aria-label={t(answered === null ? 'quiz.play' : 'quiz.replay')} title={t(answered === null ? 'quiz.play' : 'quiz.replay')} onClick={() => speak(question.word)}><i className="ph-fill ph-speaker-high" /></button>
            <span style={{ fontWeight: 600, marginTop: 8 }}>{t(answered === null ? 'quiz.play' : 'quiz.replay')}</span>
          </>
        )}

        {question.kind === 'fill' && (
          <>
            <span className="study-kicker">{t('quiz.qFill')}</span>
            <p data-quiz-sentence className="study-sentence">
              {fill.before}
              <span className={`blank${answered === null ? '' : answered ? ' correct' : ' wrong'}`}>{answered === null ? '        ' : fill.token}</span>
              {fill.after}
            </p>
            {fill.definition && <p style={{ margin: 0, fontSize: 15, color: 'var(--color-text-2)' }}>{t('quiz.clue', { definition: fill.definition })}</p>}
            <form
              className="study-type"
              onSubmit={(e) => {
                e.preventDefault()
                if (answered === null && typed.trim()) record(checkFill(fill, typed))
              }}
            >
              <input
                className="input"
                value={typed}
                autoFocus
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                disabled={answered !== null}
                placeholder={t('quiz.typeHere')}
                aria-label={t('quiz.typeHere')}
                onChange={(e) => setTyped(e.target.value)}
              />
              {answered === null && <button className="btn btn-primary" type="submit" disabled={!typed.trim()}>{t('quiz.check')}</button>}
            </form>
            {answered === null && (
              <div className="study-tools" style={{ alignItems: 'center' }}>
                <span className="card-meta">{t('quiz.hint', { letter: fill.token[0].toLowerCase() })}</span>
                <button className="btn btn-ghost" type="button" onClick={() => record(false)}>{t('quiz.skip')}</button>
              </div>
            )}
          </>
        )}
      </section>

      {options.length > 0 && (
        <div className="study-options" role="group" aria-label={t(question.kind === 'listen' ? 'quiz.qListen' : 'quiz.qMeaning')}>
          {options.map((o, idx) => (
            <button key={o} type="button" className={optionClass(idx)} disabled={answered !== null} onClick={() => choose(idx)}>
              <span className="mark" aria-hidden>{answered !== null && idx === answerIdx ? <i className="ph ph-check" /> : answered !== null && idx === picked && !answered ? <i className="ph ph-x" /> : <i className="ph ph-circle" style={{ opacity: 0.35 }} />}</span>
              <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{o}</span>
            </button>
          ))}
        </div>
      )}

      {answered !== null && (
        <div className={`study-verdict${answered ? '' : ' bad'}`}>
          <div className="msg" role="status">
            <b>{t(answered ? 'quiz.correct' : 'quiz.wrong')}{!answered && <> {t('quiz.answerWas', { answer: correctText(question) })}</>}</b>
            {detail && <span>{detail}</span>}
          </div>
          <button type="button" className="btn" autoFocus onClick={next}>{t(isLast ? 'quiz.finish' : 'quiz.next')} <i className="ph ph-arrow-right" aria-hidden /></button>
        </div>
      )}
    </>,
    question.kind,
  )
}

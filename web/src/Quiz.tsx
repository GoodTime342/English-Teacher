import { useEffect, useState } from 'react'
import type { Backend } from './backend'
import { useI18n } from './i18n'
import { buildQuiz, canQuiz, checkFill, correctText, type FillQ, type Question } from './quizEngine'
import { speak, supported } from './speech'
import type { VocabWord } from './types'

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
    <div className="card elev-md" data-quiz={kind} style={{ padding: 24, gap: 18, maxWidth: 640 }}>{children}</div>
  )

  // ---- start
  if (!questions) {
    return shell(
      canQuiz(words) ? (
        <>
          <h3 style={{ margin: 0 }}>{t('quiz.title')}</h3>
          <p style={{ margin: 0, color: 'var(--color-neutral-400)' }}>{t('quiz.intro', { n: QUIZ_LENGTH })}</p>
          <div><button className="btn btn-primary" onClick={begin}><i className="ph ph-play" />{t('quiz.start')}</button></div>
        </>
      ) : (
        <p style={{ margin: 0, color: 'var(--color-neutral-400)' }}>{t('quiz.needMore')}</p>
      ),
    )
  }

  // ---- nothing could be built
  if (questions.length === 0) {
    return shell(
      <>
        <p style={{ margin: 0, color: 'var(--color-neutral-400)' }}>{t('quiz.needMore')}</p>
        <div><button className="btn btn-secondary" onClick={onExit}>{t('quiz.backToCards')}</button></div>
      </>,
    )
  }

  // ---- results
  if (finished) {
    const score = results.filter((r) => r.correct).length
    const pct = score / questions.length
    const missed = results.filter((r) => !r.correct)
    return shell(
      <>
        <div>
          <h6 style={{ color: 'var(--color-accent)', margin: '0 0 6px' }}>{t('quiz.title')}</h6>
          <h2 style={{ margin: 0 }}>{t('quiz.result', { score, total: questions.length })}</h2>
          <p style={{ margin: '8px 0 0', color: 'var(--color-neutral-400)' }}>{t(pct >= 0.8 ? 'quiz.great' : pct >= 0.5 ? 'quiz.good' : 'quiz.keep')}</p>
        </div>
        <div>
          <div className="card-kicker" style={{ marginBottom: 8 }}>{t('quiz.missed')}</div>
          {missed.length === 0 && <div style={{ fontSize: 14 }}>{t('quiz.noneMissed')}</div>}
          {missed.map(({ q: m }) => (
            <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '8px 0', borderTop: '1px solid var(--color-divider)' }}>
              <div style={{ minWidth: 0 }}>
                <b style={{ fontWeight: 600 }}>{m.word}</b>
                <div style={{ fontSize: 13, color: 'var(--color-neutral-400)' }}>{m.definition || m.example}</div>
              </div>
              <button className="btn btn-ghost" aria-label={t('vocab.hear')} onClick={() => speak(m.word)}><i className="ph ph-speaker-high" /></button>
            </div>
          ))}
        </div>
        <p className="card-meta" style={{ margin: 0 }}>{t('quiz.srsNote')}</p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-primary" onClick={begin}>{t('quiz.again')}</button>
          <button className="btn btn-secondary" onClick={onExit}>{t('quiz.backToCards')}</button>
        </div>
      </>,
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
    if (answered === null) return 'card option'
    if (idx === answerIdx) return 'card option correct'
    return idx === picked ? 'card option wrong' : 'card option dim'
  }
  const fill = question as FillQ

  return shell(
    <>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <span className="card-kicker">{t('quiz.progress', { n: i + 1, total })}</span>
        <button className="btn btn-ghost" onClick={onExit}>{t('quiz.exit')}</button>
      </div>
      <div style={{ height: 4, borderRadius: 2, background: 'var(--color-neutral-800)' }}>
        <div style={{ width: `${((i + (answered === null ? 0 : 1)) / total) * 100}%`, height: '100%', borderRadius: 2, background: 'var(--color-accent)', transition: 'width .25s' }} />
      </div>

      {question.kind === 'meaning' && (
        <>
          <h6 style={{ margin: 0, color: 'var(--color-neutral-400)' }}>{t('quiz.qMeaning')}</h6>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span data-quiz-word style={{ fontSize: 34, fontWeight: 500, letterSpacing: '-.02em', fontFamily: 'var(--font-heading)' }}>{question.word}</span>
            {question.phonetic && <span style={{ fontSize: 13, color: 'var(--color-neutral-400)' }}>{question.phonetic}</span>}
            <button className="btn btn-ghost" aria-label={t('vocab.hear')} onClick={() => speak(question.word)}><i className="ph ph-speaker-high" /></button>
          </div>
        </>
      )}

      {question.kind === 'listen' && (
        <>
          <h6 style={{ margin: 0, color: 'var(--color-neutral-400)' }}>{t('quiz.qListen')}</h6>
          <div><button className="playbtn" onClick={() => speak(question.word)}><i className="ph ph-speaker-high" />{t(answered === null ? 'quiz.play' : 'quiz.replay')}</button></div>
        </>
      )}

      {question.kind === 'fill' && (
        <>
          <h6 style={{ margin: 0, color: 'var(--color-neutral-400)' }}>{t('quiz.qFill')}</h6>
          <p data-quiz-sentence style={{ margin: 0, fontSize: 22, lineHeight: 1.45 }}>
            {fill.before}
            <span className={`blank${answered === null ? '' : answered ? ' correct' : ' wrong'}`}>{answered === null ? '        ' : fill.token}</span>
            {fill.after}
          </p>
          {fill.definition && <p style={{ margin: 0, fontSize: 14, color: 'var(--color-neutral-400)' }}>{t('quiz.clue', { definition: fill.definition })}</p>}
          <form
            style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}
            onSubmit={(e) => {
              e.preventDefault()
              if (answered === null && typed.trim()) record(checkFill(fill, typed))
            }}
          >
            <input
              className="input"
              style={{ flex: 1, minWidth: 180 }}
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
            {answered === null && (
              <>
                <button className="btn btn-primary" type="submit" disabled={!typed.trim()}>{t('quiz.check')}</button>
                <button className="btn btn-ghost" type="button" onClick={() => record(false)}>{t('quiz.skip')}</button>
              </>
            )}
          </form>
          {answered === null && <div className="card-meta">{t('quiz.hint', { letter: fill.token[0].toLowerCase() })}</div>}
        </>
      )}

      {options.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {options.map((o, idx) => (
            <button key={o} className={optionClass(idx)} disabled={answered !== null} onClick={() => choose(idx)}>
              {answered !== null && idx === answerIdx && <i className="ph ph-check-circle" style={{ marginRight: 8, color: 'var(--color-accent-2-700)' }} />}
              {answered !== null && idx === picked && !answered && <i className="ph ph-x-circle" style={{ marginRight: 8, color: 'var(--color-danger)' }} />}
              {o}
            </button>
          ))}
        </div>
      )}

      {answered !== null && (
        <>
          <div role="status" className={`feedback ${answered ? 'ok' : 'bad'}`}>
            <b>{t(answered ? 'quiz.correct' : 'quiz.wrong')}</b>
            {!answered && <span> {t('quiz.answerWas', { answer: correctText(question) })}</span>}
            <div style={{ fontSize: 13, marginTop: 4, color: 'var(--color-neutral-400)' }}>{detail}</div>
          </div>
          <div><button className="btn btn-primary" autoFocus onClick={next}>{t(isLast ? 'quiz.finish' : 'quiz.next')} <i className="ph ph-arrow-right" /></button></div>
        </>
      )}
    </>,
    question.kind,
  )
}

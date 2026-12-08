import { useState } from 'react'
import type { Backend } from '../backend'
import Brand from '../ui/Brand'
import GoalPicker from '../progress/GoalPicker'
import { goalText, parseGoal } from '../progress/goals'
import { useLoad } from '../ui/hooks'
import { Pending } from '../ui/Pending'
import { useI18n } from '../i18n'
import Req from '../ui/Req'
import LangSwitch from '../ui/LangSwitch'
import type { PlacementResult, User } from '../types'
import './onboarding.css'

type Props = { backend: Backend; user: User; defaultName?: string; goalOnly?: boolean; onDone: (u: User) => void }


export default function Onboarding({ backend, user, defaultName = '', goalOnly = false, onDone }: Props) {
  const { t, levelName } = useI18n()
  const guest = !user.account
  const short = guest || goalOnly // only the goal: a guest who replays this, or a guest who has just made an account
  const [step, setStep] = useState(short ? 1 : 0)
  const [name, setName] = useState(user.name || defaultName)
  const [goals, setGoals] = useState(() => parseGoal(user.goal))
  const [qi, setQi] = useState(0)
  const [answers, setAnswers] = useState<{ question_id: number; choice: number }[]>([])
  const [result, setResult] = useState<PlacementResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const questions = useLoad(() => (guest ? Promise.resolve([]) : backend.placementQuestions()))

  async function guard(fn: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(String((e as Error).message ?? e))
    } finally {
      setBusy(false)
    }
  }

  const qs = questions.data
  const answer = (choice: number) =>
    guard(async () => {
      const next = [...answers.slice(0, qi), { question_id: qs![qi].id, choice }]
      setAnswers(next)
      if (qi >= qs!.length - 1) {
        setResult(await backend.submitPlacement(next))
        setStep(3)
      } else setQi(qi + 1)
    })
  // Stopping the test at any point: what was answered is scored (the server leaves out the questions after the last answer) and the
  // result is shown with a note that it is rougher. With nothing answered it starts at the lowest level, as before.
  const skipTest = () =>
    guard(async () => {
      const done = answers.slice(0, qi)
      const r = await backend.submitPlacement(done)
      if (!done.length) return onDone(r.user)
      setResult(r)
      setStep(3)
    })
  const finishGuest = async (goal?: string) => {
    if (goal) await backend.updateMe({ goal })
    const done = await backend.submitPlacement([])
    onDone(done.user)
  }
  const back = () => (step === 2 && qi > 0 ? setQi(qi - 1) : setStep(step - 1))
  const next = <i className="ph ph-arrow-right" />
  const steps = short ? [1] : [0, 1, 2, 3]
  const canBack = !short && (step === 1 || step === 2) && !busy

  return (
    <div className="ob" data-onboarding>
      <div className="ob-top">
        <Brand style={{ padding: 0 }} />
        <LangSwitch />
      </div>
      <div className="ob-head">
        {canBack ? <button type="button" className="ob-back" data-ob-back aria-label={t('common.back')} onClick={back}><i className="ph ph-arrow-left" /></button> : <span className="ob-back-gap" aria-hidden />}
        <div className="ob-bar" aria-hidden style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
          {steps.map((i) => <span key={i} className={i <= step ? 'on' : ''} />)}
        </div>
        {steps.length > 1 && <span className="ob-count">{t('onb2.step', { n: steps.indexOf(step) + 1, total: steps.length })}</span>}
      </div>

      {step === 0 && !guest && (
        <section className="ob-step">
          <span className="kicker">{t('ob.welcome')}</span>
          <h1 className="ob-title">{t('ob.headline')}</h1>
          <div className="field ob-field">
            <label htmlFor="ob-name">{t('ob.nameLabel')}<Req /></label>
            <input id="ob-name" aria-required="true" className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <button className="btn btn-primary btn-lg ob-next" disabled={!name.trim() || busy} onClick={() => guard(async () => (await backend.updateMe({ name: name.trim() }), setStep(1)))}>
            {t('common.continue')} {next}
          </button>
        </section>
      )}

      {step === 1 && (
        <section className="ob-step">
          <span className="kicker">{t('ob.goalKicker')}</span>
          <h1 className="ob-title">{t('ob.goalTitle')}</h1>
          <p className="ob-sub">{t('goal.many')}</p>
          <GoalPicker value={goals} onChange={setGoals} />
          <button className="btn btn-primary btn-lg ob-next" disabled={busy || !goalText(goals)} onClick={() => guard(async () => {
            const goal = goalText(goals)
            if (guest) return finishGuest(goal)
            if (goalOnly) return onDone(await backend.updateMe({ goal }))
            await backend.updateMe({ goal })
            setQi(0)
            setAnswers([])
            setStep(2)
          })}>
            {t('common.continue')} {next}
          </button>
          <button type="button" className="ob-link" data-skip-goal disabled={busy} onClick={() => guest ? guard(() => finishGuest()) : goalOnly ? onDone(user) : (setQi(0), setAnswers([]), setStep(2))}>{t('common.skip')}</button>
        </section>
      )}

      {step === 2 && (
        <section className="ob-step">
          {!qs ? (
            <Pending error={questions.error} reload={questions.reload} />
          ) : (
            <>
              <span className="kicker">{t('ob.placement', { n: qi + 1, total: qs.length })}</span>
              {qi === 0 && <p className="ob-sub">{t('ob.skipHint')}</p>}
              <h2 className="ob-q">{qs[qi].prompt}</h2>
              <div className="ob-opts">
                {qs[qi].options.map((o, i) => (
                  <button key={o} type="button" className="ob-opt" disabled={busy} onClick={() => answer(i)}>{o}</button>
                ))}
              </div>
              <button type="button" className="ob-link" data-skip-test disabled={busy} onClick={skipTest}>{t(qi > 0 ? 'ob.skipRest' : 'common.skip')}</button>
            </>
          )}
        </section>
      )}

      {step === 3 && result && (
        <section className="ob-result" data-ob-result>
          <span className="kicker">{t('ob.levelKicker')}</span>
          <span className="ob-level">{result.level}</span>
          <b className="ob-level-name">{levelName(result.level)}</b>
          <p className="ob-sub">{t('ob.levelText', { score: result.score, total: result.answered ?? result.total, level: result.level })}</p>
          {(result.answered ?? result.total) < result.total && <p role="status" data-ob-partial className="ob-note">{t('ob.partial', { n: result.answered ?? 0, total: result.total })}</p>}
          <button className="btn btn-primary btn-lg" onClick={() => onDone(result.user)}>{t('ob.toDashboard')} {next}</button>
        </section>
      )}
      {error && <p role="alert" className="ob-error">{error}</p>}
    </div>
  )
}

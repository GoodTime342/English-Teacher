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

type Props = { backend: Backend; user: User; defaultName?: string; goalOnly?: boolean; onDone: (u: User) => void }

const col = { display: 'flex', flexDirection: 'column', gap: 16 } as const
const kicker = { color: 'var(--color-accent)', margin: 0 } as const
const muted = { color: 'var(--color-neutral-400)', maxWidth: 460 } as const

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

  return (
    <div style={{ maxWidth: 560, marginTop: 32, display: 'flex', flexDirection: 'column', gap: 24 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <Brand style={{ padding: 0 }} />
        <LangSwitch />
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        {(short ? [1] : [0, 1, 2, 3]).map((i) => (
          <span key={i} style={{ width: 32, height: 3, borderRadius: 2, background: i <= step ? 'var(--color-accent)' : 'var(--color-neutral-800)' }} />
        ))}
      </div>

      {step === 0 && !guest && (
        <div style={col}>
          <h6 style={kicker}>{t('ob.welcome')}</h6>
          <h1 style={{ margin: 0 }}>{t('ob.headline')}</h1>
          <div className="field">
            <label htmlFor="ob-name">{t('ob.nameLabel')}<Req /></label>
            <input id="ob-name" aria-required="true" className="input" value={name} onChange={(e) => setName(e.target.value)} style={{ maxWidth: 280 }} />
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-primary" disabled={!name.trim() || busy} onClick={() => guard(async () => (await backend.updateMe({ name: name.trim() }), setStep(1)))}>
              {t('common.continue')} {next}
            </button>
          </div>
        </div>
      )}

      {step === 1 && (
        <div style={col}>
          <h6 style={kicker}>{t('ob.goalKicker')}</h6>
          <h1 style={{ margin: 0 }}>{t('ob.goalTitle')}</h1>
          <p style={{ ...muted, margin: 0 }}>{t('goal.many')}</p>
          <GoalPicker value={goals} onChange={setGoals} />
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-primary" disabled={busy || !goalText(goals)} onClick={() => guard(async () => {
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
            {!short && <button className="btn btn-ghost" onClick={back}>{t('common.back')}</button>}
            <button className="btn btn-ghost" data-skip-goal disabled={busy} onClick={() => guest ? guard(() => finishGuest()) : goalOnly ? onDone(user) : (setQi(0), setAnswers([]), setStep(2))}>{t('common.skip')}</button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div style={col}>
          {!qs ? (
            <Pending error={questions.error} reload={questions.reload} />
          ) : (
            <>
              <h6 style={kicker}>{t('ob.placement', { n: qi + 1, total: qs.length })}</h6>
              {qi === 0 && <p style={{ ...muted, margin: 0 }}>{t('ob.skipHint')}</p>}
              <h2 style={{ margin: 0 }}>{qs[qi].prompt}</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {qs[qi].options.map((o, i) => (
                  <button key={o} className="card option" disabled={busy} onClick={() => answer(i)}>{o}</button>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-ghost" onClick={back}>{t('common.back')}</button>
                <button className="btn btn-ghost" data-skip-test disabled={busy} onClick={skipTest}>{t(qi > 0 ? 'ob.skipRest' : 'common.skip')}</button>
              </div>
            </>
          )}
        </div>
      )}

      {step === 3 && result && (
        <div style={col}>
          <h6 style={kicker}>{t('ob.levelKicker')}</h6>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
            <span style={{ fontSize: 72, fontWeight: 500, letterSpacing: '-.03em', color: 'var(--color-accent-300)' }}>{result.level}</span>
            <span style={{ fontSize: 16, color: 'var(--color-neutral-400)' }}>{levelName(result.level)}</span>
          </div>
          <p style={muted}>{t('ob.levelText', { score: result.score, total: result.answered ?? result.total, level: result.level })}</p>
          {(result.answered ?? result.total) < result.total && <p role="status" data-ob-partial style={{ ...muted, margin: 0, fontSize: 13 }}>{t('ob.partial', { n: result.answered ?? 0, total: result.total })}</p>}
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-primary" onClick={() => onDone(result.user)}>{t('ob.toDashboard')} {next}</button>
          </div>
        </div>
      )}
      {error && <p style={{ color: 'var(--color-danger)', margin: 0 }}>{error}</p>}
    </div>
  )
}

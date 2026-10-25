import { useState } from 'react'
import type { Backend } from './backend'
import Brand from './Brand'
import { GOALS } from './data'
import { Pending, useLoad } from './hooks'
import { useI18n, type Key } from './i18n'
import LangSwitch from './LangSwitch'
import type { PlacementResult, User } from './types'

type Props = { backend: Backend; user: User; defaultName?: string; onDone: (u: User) => void }

const col = { display: 'flex', flexDirection: 'column', gap: 16 } as const
const kicker = { color: 'var(--color-accent)', margin: 0 } as const
const muted = { color: 'var(--color-neutral-400)', maxWidth: 460 } as const
const pick = (on: boolean) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, border: 0, color: 'inherit', font: '500 14px var(--font-body)', cursor: 'pointer', textAlign: 'left', boxShadow: on ? 'inset 0 0 0 1px var(--color-accent)' : 'none' }) as const

export default function Onboarding({ backend, user, defaultName = '', onDone }: Props) {
  const { t, levelName } = useI18n()
  const [step, setStep] = useState(0)
  const [name, setName] = useState(user.name || defaultName)
  const [goal, setGoal] = useState(0)
  const [qi, setQi] = useState(0)
  const [answers, setAnswers] = useState<{ question_id: number; choice: number }[]>([])
  const [result, setResult] = useState<PlacementResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const questions = useLoad(() => backend.placementQuestions())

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
  // skipping the test: nothing answered, so it starts at the lowest level (the level can be retaken from Settings)
  const skipTest = () => guard(async () => onDone((await backend.submitPlacement([])).user))
  const back = () => (step === 2 && qi > 0 ? setQi(qi - 1) : setStep(step - 1))
  const next = <i className="ph ph-arrow-right" />

  return (
    <div style={{ maxWidth: 560, marginTop: 32, display: 'flex', flexDirection: 'column', gap: 24 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <Brand style={{ padding: 0 }} />
        <LangSwitch />
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} style={{ width: 32, height: 3, borderRadius: 2, background: i <= step ? 'var(--color-accent)' : 'var(--color-neutral-800)' }} />
        ))}
      </div>

      {step === 0 && (
        <div style={col}>
          <h6 style={kicker}>{t('ob.welcome')}</h6>
          <h1 style={{ margin: 0 }}>{t('ob.headline')}</h1>
          <p style={muted}>{t('ob.intro')}</p>
          <div className="field">
            <label htmlFor="ob-name">{t('ob.nameLabel')}</label>
            <input id="ob-name" className="input" value={name} onChange={(e) => setName(e.target.value)} style={{ maxWidth: 280 }} />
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
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {GOALS.map((g, i) => (
              <button key={g.key} className="card" style={pick(goal === i)} onClick={() => setGoal(i)}>
                <i className={`ph ${g.icon}`} style={{ fontSize: 20, color: 'var(--color-accent)' }} />
                <span style={{ flex: 1 }}>
                  {t(`goal.${g.key}.t` as Key)}
                  <span style={{ display: 'block', fontWeight: 400, fontSize: 12, color: 'var(--color-neutral-400)' }}>{t(`goal.${g.key}.d` as Key)}</span>
                </span>
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-primary" disabled={busy} onClick={() => guard(async () => (await backend.updateMe({ goal: GOALS[goal].t }), setQi(0), setAnswers([]), setStep(2)))}>
              {t('common.continue')} {next}
            </button>
            <button className="btn btn-ghost" onClick={back}>{t('common.back')}</button>
            <button className="btn btn-ghost" data-skip-goal disabled={busy} onClick={() => (setQi(0), setAnswers([]), setStep(2))}>{t('common.skip')}</button>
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
              <h2 style={{ margin: 0 }}>{qs[qi].prompt}</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {qs[qi].options.map((o, i) => (
                  <button key={o} className="card option" disabled={busy} onClick={() => answer(i)}>{o}</button>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-ghost" onClick={back}>{t('common.back')}</button>
                <button className="btn btn-ghost" data-skip-test disabled={busy} onClick={skipTest}>{t('common.skip')}</button>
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
          <p style={muted}>{t('ob.levelText', { score: result.score, total: result.total, level: result.level })}</p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-primary" onClick={() => onDone(result.user)}>{t('ob.toDashboard')} {next}</button>
          </div>
        </div>
      )}
      {error && <p style={{ color: 'var(--color-danger)', margin: 0 }}>{error}</p>}
    </div>
  )
}

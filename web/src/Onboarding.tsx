import { useState } from 'react'
import { GOALS, QUESTIONS, levelFromScore, type Level } from './data'

type Props = { name: string; setName: (n: string) => void; onDone: (level: Level) => void }

const col = { display: 'flex', flexDirection: 'column', gap: 16 } as const
const kicker = { color: 'var(--color-accent)', margin: 0 } as const
const muted = { color: 'var(--color-neutral-400)', maxWidth: 460 } as const
const pick = (on: boolean) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, border: 0, color: 'inherit', font: '500 14px Inter', cursor: 'pointer', textAlign: 'left', boxShadow: on ? 'inset 0 0 0 1px var(--color-accent)' : 'none' }) as const

export default function Onboarding({ name, setName, onDone }: Props) {
  const [step, setStep] = useState(0)
  const [goal, setGoal] = useState(0)
  const [qi, setQi] = useState(0)
  const [score, setScore] = useState(0)
  const [level, levelName] = levelFromScore(score)

  const answer = (i: number) => {
    const s = score + (i === QUESTIONS[qi].a ? 1 : 0)
    setScore(s)
    if (qi >= QUESTIONS.length - 1) setStep(3)
    else setQi(qi + 1)
  }
  const back = () => (step === 2 && qi > 0 ? setQi(qi - 1) : setStep(step - 1))
  const next = () => (setStep(step + 1), setQi(0), setScore(0))

  return (
    <div style={{ maxWidth: 560, marginTop: 32, display: 'flex', flexDirection: 'column', gap: 24 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 18, fontWeight: 500 }}>
        <i className="ph ph-waveform" style={{ color: 'var(--color-accent)', fontSize: 22 }} />
        Talkwise
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} style={{ width: 32, height: 3, borderRadius: 2, background: i <= step ? 'var(--color-accent)' : 'var(--color-neutral-800)' }} />
        ))}
      </div>

      {step === 0 && (
        <div style={col}>
          <h6 style={kicker}>Welcome</h6>
          <h1 style={{ margin: 0 }}>Speak English with a teacher who is always available.</h1>
          <p style={muted}>Practise one-on-one with Emma, your AI teacher. No audience, no pressure, any time of day. First, a few questions to find your level.</p>
          <div className="field">
            <label>What should Emma call you?</label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} style={{ maxWidth: 280 }} />
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-primary" disabled={!name.trim()} onClick={next}>Continue <i className="ph ph-arrow-right" /></button>
          </div>
        </div>
      )}

      {step === 1 && (
        <div style={col}>
          <h6 style={kicker}>Your goal</h6>
          <h1 style={{ margin: 0 }}>Why are you learning English?</h1>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {GOALS.map((g, i) => (
              <button key={g.t} className="card" style={pick(goal === i)} onClick={() => setGoal(i)}>
                <i className={`ph ${g.icon}`} style={{ fontSize: 20, color: 'var(--color-accent)' }} />
                <span style={{ flex: 1 }}>
                  {g.t}
                  <span style={{ display: 'block', fontWeight: 400, fontSize: 12, color: 'var(--color-neutral-400)' }}>{g.d}</span>
                </span>
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-primary" onClick={next}>Continue <i className="ph ph-arrow-right" /></button>
            <button className="btn btn-ghost" onClick={back}>Back</button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div style={col}>
          <h6 style={kicker}>Placement · {qi + 1} of {QUESTIONS.length}</h6>
          <h2 style={{ margin: 0 }}>{QUESTIONS[qi].q}</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {QUESTIONS[qi].o.map((t, i) => (
              <button key={t} className="card option" onClick={() => answer(i)}>{t}</button>
            ))}
          </div>
          <button className="btn btn-ghost" onClick={back} style={{ alignSelf: 'flex-start' }}>Back</button>
        </div>
      )}

      {step === 3 && (
        <div style={col}>
          <h6 style={kicker}>Your starting level</h6>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
            <span style={{ fontSize: 72, fontWeight: 500, letterSpacing: '-.03em', color: 'var(--color-accent-300)' }}>{level}</span>
            <span style={{ fontSize: 16, color: 'var(--color-neutral-400)' }}>{levelName}</span>
          </div>
          <p style={muted}>You answered {score} of {QUESTIONS.length} correctly. Emma will start with {level} scenarios and vocabulary, and adjust as you speak. You can retake this at any time.</p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-primary" onClick={() => onDone(level)}>Go to dashboard <i className="ph ph-arrow-right" /></button>
          </div>
        </div>
      )}
    </div>
  )
}

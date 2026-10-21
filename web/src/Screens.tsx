import { useState, type CSSProperties } from 'react'
import { LEVELS, LEVEL_WORDS, SCENARIOS, VOCAB, type Level, type Scenario } from './data'
import type { Result } from './Chat'

const A = 'var(--color-accent)'
const heading = (kicker: string, title: string, sub?: string) => (
  <div>
    <h6 style={{ color: A, margin: '0 0 8px' }}>{kicker}</h6>
    <h1 style={{ margin: 0 }}>{title}</h1>
    {sub && <p style={{ color: 'var(--color-neutral-400)', marginTop: 6 }}>{sub}</p>}
  </div>
)
const stack: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 20 }
const btnCard: CSSProperties = { border: 0, color: 'inherit', fontFamily: 'Inter', textAlign: 'left', cursor: 'pointer' }

function ScenarioCard({ s, onStart }: { s: Scenario; onStart: (s: Scenario) => void }) {
  return (
    <button className="card elev-sm hovercard" style={{ ...btnCard, minHeight: 150 }} onClick={() => onStart(s)}>
      <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span className="tag tag-accent">{s.level}</span>
        <span className="card-meta"><i className="ph ph-clock" />{s.time}</span>
      </span>
      <span className="card-title">{s.title}</span>
      <span className="card-body">{s.desc}</span>
      <span className="card-meta">{s.words} target words</span>
    </button>
  )
}

// Streak, words learned, history and weekly minutes are placeholders until the user database exists.
export function Home({ name, level, onStart, goScen }: { name: string; level: Level; onStart: (s: Scenario) => void; goScen: () => void }) {
  const now = new Date()
  const hour = now.getHours()
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const mine = SCENARIOS.filter((s) => s.level === level)
  const recs = [...mine, ...SCENARIOS.filter((s) => s.level !== level)].slice(0, 3)
  const next = recs[0]
  const nextIdx = LEVELS.indexOf(level) + 1
  const daily = [
    { icon: 'ph-check-circle', color: A, t: 'Speak for 10 minutes', s: '10 of 10 min' },
    { icon: 'ph-circle-dashed', color: 'var(--color-neutral-500)', t: 'Review 5 words', s: '2 of 5 words' },
    { icon: 'ph-circle-dashed', color: 'var(--color-neutral-500)', t: 'Finish one scenario', s: '0 of 1' },
  ]
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
      <div>
        <h6 style={{ color: A, margin: '0 0 8px' }}>{now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</h6>
        <h1 style={{ margin: 0 }}>{greet}, {name}.</h1>
      </div>
      <div className="grid2">
        <div className="card elev-sm" style={{ padding: 20, gap: 14, background: 'linear-gradient(135deg,var(--color-accent-900),var(--color-surface) 70%)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="avatar">E</div>
            <div><div className="card-kicker">Next in your plan</div><div style={{ fontSize: 12, color: 'var(--color-neutral-400)' }}>with Emma, your AI teacher</div></div>
          </div>
          <div className="card-title" style={{ fontSize: 24 }}>{next.title}</div>
          <p className="card-body" style={{ flex: 'none', maxWidth: 440 }}>{next.desc} Targets: {next.targets.join(', ')}.</p>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button className="btn btn-primary" onClick={() => onStart(next)}><i className="ph ph-microphone" />Start speaking</button>
            <span className="card-meta">{next.level} · {next.time}</span>
          </div>
        </div>
        <div className="card elev-sm" style={{ padding: 20, gap: 12 }}>
          <div className="card-kicker">Level progress</div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
            <span style={{ fontSize: 40, fontWeight: 500, letterSpacing: '-.02em' }}>{level}</span>
            <span className="card-meta">62% to {LEVELS[nextIdx] ?? level}</span>
          </div>
          <div style={{ height: 4, borderRadius: 2, background: 'var(--color-neutral-800)' }}><div style={{ width: '62%', height: '100%', borderRadius: 2, background: A }} /></div>
          <div style={{ display: 'flex', gap: 24, marginTop: 4 }}>
            <div><div style={{ fontSize: 22, fontWeight: 500 }}>12</div><div className="card-meta">day streak</div></div>
            <div><div style={{ fontSize: 22, fontWeight: 500 }}>214</div><div className="card-meta">words learned</div></div>
          </div>
        </div>
      </div>
      <div className="grid3">
        {daily.map((g) => (
          <div key={g.t} className="card elev-sm" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <i className={`ph ${g.icon}`} style={{ fontSize: 22, color: g.color }} />
            <div style={{ flex: 1 }}><div style={{ fontSize: 14, fontWeight: 500 }}>{g.t}</div><div className="card-meta">{g.s}</div></div>
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <h4 style={{ margin: 0 }}>Recommended for {level}</h4>
          <button className="btn btn-ghost" onClick={goScen}>All scenarios <i className="ph ph-arrow-right" /></button>
        </div>
        <div className="grid3">
          {recs.map((s) => (
            <button key={s.id} className="card elev-sm hovercard" style={btnCard} onClick={() => onStart(s)}>
              <span className="card-kicker">{s.level} · {s.time}</span>
              <span className="card-title">{s.title}</span>
              <span className="card-body" style={{ flex: 'none' }}>{s.desc}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

export function Scenarios({ onStart }: { onStart: (s: Scenario) => void }) {
  const [filter, setFilter] = useState<'All' | Level>('All')
  const list = SCENARIOS.filter((s) => filter === 'All' || s.level === filter)
  return (
    <div style={stack}>
      {heading('Practice', 'Scenarios', 'Scripts are matched to your level and vocabulary list.')}
      <div className="seg" style={{ alignSelf: 'flex-start' }}>
        {(['All', ...LEVELS] as const).map((f, i) => (
          <button key={f} onClick={() => setFilter(f)} className="seg-opt" style={{ border: 0, borderLeft: i ? '1px solid var(--color-divider)' : 0, background: 'transparent', color: filter === f ? A : 'var(--color-text)', boxShadow: filter === f ? 'inset 0 0 0 1px var(--color-accent)' : 'none' }}>{f}</button>
        ))}
      </div>
      {list.length === 0 && <p style={{ color: 'var(--color-neutral-400)' }}>No scenarios for {filter} yet.</p>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(250px,1fr))', gap: 16 }}>
        {list.map((s) => <ScenarioCard key={s.id} s={s} onStart={onStart} />)}
      </div>
    </div>
  )
}

export function Summary({ result, goScen, goHome, goVocab }: { result: Result; goScen: () => void; goHome: () => void; goVocab: () => void }) {
  const { messages, seconds, scenario } = result
  const mine = messages.filter((m) => m.who === 'me')
  const text = mine.map((m) => m.text.toLowerCase()).join(' ')
  const usedWords = scenario.targets.filter((t) => text.includes(t))
  const fixes = mine.flatMap((m) => (m.fix ? [m.fix] : []))
  const mm = Math.floor(seconds / 60)
  const ss = String(Math.round(seconds % 60)).padStart(2, '0')
  const stats = [
    { v: `${mm}:${ss}`, l: 'session time' },
    { v: `${Math.round((usedWords.length / scenario.targets.length) * 100)}%`, l: 'target words used' },
    { v: String(fixes.length), l: 'corrections' },
    { v: String(mine.length), l: 'turns spoken' },
  ]
  const title = mine.length === 0 ? 'Session ended before you spoke.' : fixes.length === 0 ? 'Great session. No corrections needed.' : 'Good session. Review the corrections below.'
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <div>
        <h6 style={{ color: A, margin: '0 0 8px' }}>Session summary · {scenario.title}</h6>
        <h1 style={{ margin: 0, maxWidth: 640 }}>{title}</h1>
      </div>
      <div className="grid4">
        {stats.map((s) => (
          <div key={s.l} className="card elev-sm"><div style={{ fontSize: 28, fontWeight: 500, letterSpacing: '-.02em' }}>{s.v}</div><div className="card-meta">{s.l}</div></div>
        ))}
      </div>
      <div className="grid2b">
        <div className="card elev-sm" style={{ padding: 18, gap: 12 }}>
          <h4 style={{ margin: 0 }}>Corrections to review</h4>
          {fixes.length === 0 && <div className="card-meta">Nothing to fix this time.</div>}
          {fixes.map((f, i) => (
            <div key={i} className="fixbox" style={{ maxWidth: 'none', fontSize: 14 }}>
              <span style={{ color: 'var(--color-neutral-500)', textDecoration: 'line-through' }}>{f.wrong}</span> <i className="ph ph-arrow-right" style={{ color: A }} />{' '}
              <b style={{ fontWeight: 500, color: 'var(--color-accent-300)' }}>{f.right}</b>
              <div style={{ fontSize: 12, color: 'var(--color-neutral-400)' }}>{f.why}</div>
            </div>
          ))}
        </div>
        <div className="card elev-sm" style={{ padding: 18, gap: 12 }}>
          <h4 style={{ margin: 0 }}>Target words</h4>
          {scenario.targets.map((w) => (
            <div key={w} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 14 }}>
              <b style={{ fontWeight: 500 }}>{w}</b>
              <span style={{ color: usedWords.includes(w) ? 'var(--color-accent-300)' : 'var(--color-neutral-400)' }}>{usedWords.includes(w) ? 'used' : 'not yet'}</span>
            </div>
          ))}
          <button className="btn btn-secondary" onClick={goVocab} style={{ alignSelf: 'flex-start', marginTop: 4 }}>Add to review</button>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn btn-primary" onClick={goScen}>Next scenario</button>
        <button className="btn btn-secondary" onClick={goHome}>Back to dashboard</button>
      </div>
    </div>
  )
}

export function Vocab() {
  const [vi, setVi] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const card = VOCAB[vi % VOCAB.length]
  const left = Math.max(VOCAB.length - vi, 0)
  const hear = () => {
    speechSynthesis.cancel()
    const u = new SpeechSynthesisUtterance(card.w)
    u.lang = 'en-US'
    speechSynthesis.speak(u)
  }
  return (
    <div style={stack}>
      {heading(`Review · ${left} due today`, 'Vocabulary')}
      <div className="grid2" style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', alignItems: 'start' }}>
        <div className="card elev-md" style={{ padding: 28, gap: 14, minHeight: 260, justifyContent: 'center' }}>
          <span className="tag tag-accent" style={{ alignSelf: 'flex-start' }}>{card.level}</span>
          <div style={{ fontSize: 36, fontWeight: 500, letterSpacing: '-.02em' }}>{card.w}</div>
          <div style={{ fontSize: 13, color: 'var(--color-neutral-400)' }}>{card.ph}</div>
          {flipped && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 15 }}>{card.d}</div>
              <div style={{ fontSize: 13, color: 'var(--color-accent-300)' }}>“{card.ex}”</div>
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
            {!flipped ? (
              <button className="btn btn-primary" onClick={() => setFlipped(true)}>Show meaning</button>
            ) : (
              <>
                <button className="btn btn-secondary" onClick={() => setFlipped(false)}>Again</button>
                <button className="btn btn-primary" onClick={() => (setFlipped(false), setVi(vi + 1))}>Got it</button>
              </>
            )}
            <button className="btn btn-ghost" aria-label="Hear pronunciation" onClick={hear}><i className="ph ph-speaker-high" /></button>
          </div>
        </div>
        <div className="card elev-sm" style={{ padding: '6px 12px' }}>
          <table className="table">
            <thead><tr><th>Word</th><th>Level</th><th>Status</th></tr></thead>
            <tbody>
              {VOCAB.map((v, i) => {
                const learned = i < vi
                return (
                  <tr key={v.w}>
                    <td>{v.w}</td>
                    <td><span className="tag tag-neutral">{v.level}</span></td>
                    <td style={{ color: learned ? 'var(--color-accent-300)' : 'var(--color-neutral-400)' }}>{learned ? 'Learned' : i === vi % VOCAB.length ? 'Due now' : 'Due soon'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

export function Progress({ level }: { level: Level }) {
  const cur = LEVELS.indexOf(level)
  const week: [string, number][] = [['Mon', 40], ['Tue', 65], ['Wed', 30], ['Thu', 80], ['Fri', 55], ['Sat', 0], ['Sun', 100]]
  const history = [['Ordering at a café', 'Today', '86'], ['Booking a hotel room', 'Mon', '81'], ['Asking for directions', 'Sat', '90'], ['Job interview', 'Thu', '72'], ['Introducing yourself', 'Tue', '94']]
  return (
    <div style={stack}>
      {heading('History', 'Progress')}
      <div className="card elev-sm" style={{ padding: 18, gap: 14 }}>
        <div className="card-kicker">CEFR level</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6,minmax(0,1fr))', gap: 8 }}>
          {LEVELS.map((l, i) => (
            <div key={l} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ height: 4, borderRadius: 2, background: i < cur ? A : i === cur ? 'linear-gradient(90deg,var(--color-accent) 62%,var(--color-neutral-800) 62%)' : 'var(--color-neutral-800)' }} />
              <div style={{ fontSize: 15, fontWeight: 500, color: i <= cur ? 'var(--color-text)' : 'var(--color-neutral-500)' }}>{l}</div>
              <div className="card-meta">{LEVEL_WORDS[i]}</div>
            </div>
          ))}
        </div>
      </div>
      <div className="grid2" style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)' }}>
        <div className="card elev-sm" style={{ padding: 18, gap: 14 }}>
          <div className="card-kicker">Speaking minutes · this week</div>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, height: 150 }}>
            {week.map(([d, h]) => (
              <div key={d} style={{ flex: 1, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', gap: 6 }}>
                <div style={{ width: '100%', height: `${Math.max(h, 3)}%`, borderRadius: 3, background: d === 'Sun' ? A : 'var(--color-accent-800)' }} />
                <span className="card-meta">{d}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="card elev-sm" style={{ padding: '6px 12px' }}>
          <table className="table">
            <thead><tr><th>Conversation</th><th>Date</th><th>Score</th></tr></thead>
            <tbody>
              {history.map(([t, d, s]) => (
                <tr key={t}><td>{t}</td><td style={{ color: 'var(--color-neutral-400)' }}>{d}</td><td style={{ color: 'var(--color-accent-300)' }}>{s}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

export function Settings({ fixOn, demo, setDemo, replay }: { fixOn: boolean; demo: boolean; setDemo: (v: boolean) => void; replay: () => void }) {
  const rows = [
    { t: 'AI teacher', d: 'Voice and personality', v: 'Emma · friendly' },
    { t: 'Speaking pace', d: 'How fast Emma talks', v: 'Normal' },
    { t: 'Live corrections', d: 'Show fixes during the chat', v: fixOn ? 'On' : 'Off' },
    { t: 'Interface language', d: 'Explanations and hints', v: 'Vietnamese' },
    { t: 'Daily goal', d: 'Speaking time per day', v: '10 min' },
  ]
  return (
    <div style={{ ...stack, maxWidth: 560 }}>
      {heading('Profile', 'Settings')}
      <div className="card elev-sm" style={{ padding: '6px 16px', gap: 0 }}>
        {rows.map((s) => (
          <div key={s.t} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, padding: '12px 0' }}>
            <div><div style={{ fontSize: 14, fontWeight: 500 }}>{s.t}</div><div style={{ fontSize: 12, color: 'var(--color-neutral-400)' }}>{s.d}</div></div>
            <span className="tag tag-neutral">{s.v}</span>
          </div>
        ))}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, padding: '12px 0' }}>
          <div><div style={{ fontSize: 14, fontWeight: 500 }}>Demo mode</div><div style={{ fontSize: 12, color: 'var(--color-neutral-400)' }}>Fake the voice backend in the browser</div></div>
          <button className="togglerow" onClick={() => setDemo(!demo)} aria-label="Demo mode">
            <span className="switch" style={{ background: demo ? A : 'var(--color-neutral-700)' }}><span style={{ left: demo ? 17 : 3 }} /></span>
          </button>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8 }}><button className="btn btn-secondary" onClick={replay}>Retake placement test</button></div>
    </div>
  )
}

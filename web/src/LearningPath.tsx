import { useState } from 'react'
import type { Backend } from './backend'
import { useLoad, Pending } from './hooks'
import { useI18n, type Key } from './i18n'
import { MINUTE_CHOICES, targetsAbove } from './pathPlan'
import type { LearningPath as Path, Level, PathStage, PathTask, Scenario, User } from './types'

const A = 'var(--color-accent)'
export type PathGo = 'vocab' | 'pron' | 'news'

const ICONS: Record<PathTask['kind'], string> = { review: 'ph-cards', speak: 'ph-chats-circle', pronounce: 'ph-microphone-stage', read: 'ph-newspaper' }

/** One thing to do today: what it is, how long it takes, and a button that opens it. */
export function TaskRow({ task, title, onGo }: { task: PathTask; title: string; onGo: () => void }) {
  const { t } = useI18n()
  const done = task.done === true
  return (
    <div data-path-task={task.kind} data-done={done} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderTop: '1px solid var(--color-divider)' }}>
      <i className={`ph ${done ? 'ph-check-circle' : ICONS[task.kind]}`} style={{ fontSize: 22, color: done ? A : 'var(--color-neutral-400)' }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 500, textDecoration: done ? 'line-through' : 'none', opacity: done ? 0.7 : 1 }}>{title}</div>
        <div className="card-meta">{t('common.min', { n: task.minutes })}</div>
      </div>
      <button type="button" className={`btn ${done ? 'btn-ghost' : 'btn-secondary'}`} data-path-go={task.kind} onClick={onGo}>{done ? t('path.again') : t('path.go')}</button>
    </div>
  )
}

/** What a task is called, in the interface language (the speaking task uses the scenario's own translated title when it is known). */
export function useTaskTitle(scenarios: Scenario[]) {
  const { t, scenario } = useI18n()
  return (task: PathTask) => {
    if (task.kind === 'review') return t('path.t.review', { n: task.target })
    if (task.kind === 'pronounce') return t('path.t.pronounce', { word: task.target })
    if (task.kind === 'read') return t('path.t.read')
    const s = scenarios.find((x) => x.id === task.scenario_id)
    return t('path.t.speak', { title: s ? scenario(s).title : task.title })
  }
}

/** Make the task start: open the scenario, or the page for the other kinds. */
export function useGoTask(scenarios: Scenario[], onStart: (s: Scenario) => void, go: (to: PathGo) => void) {
  return (task: PathTask) => {
    if (task.kind === 'speak') {
      const s = scenarios.find((x) => x.id === task.scenario_id)
      if (s) onStart(s)
    } else go(task.kind === 'review' ? 'vocab' : task.kind === 'pronounce' ? 'pron' : 'news')
  }
}

/** The level wanted and the minutes a day, then the path is written. */
function Setup({ backend, user, path, onMade, onCancel }: { backend: Backend; user: User; path: Path | null; onMade: (p: Path | null) => void; onCancel?: () => void }) {
  const { t } = useI18n()
  const options = targetsAbove(user.level)
  const [target, setTarget] = useState<Level>(path && options.includes(path.target_level) ? path.target_level : (options.find((l) => l >= 'B2') ?? options[0]))
  const [minutes, setMinutes] = useState<number>(path?.minutes ?? Math.max(10, user.settings.daily_goal_min ?? 10))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const chip = (on: boolean) => ({ cursor: 'pointer', padding: '8px 14px', borderRadius: 999, border: 0, font: '500 14px var(--font-body)', color: on ? A : 'inherit', background: 'transparent', boxShadow: on ? 'inset 0 0 0 1.5px var(--color-accent)' : 'inset 0 0 0 1px var(--color-divider)' }) as const

  async function make() {
    setBusy(true)
    setError('')
    try {
      onMade((await backend.makePath(target, minutes)).path)
    } catch (e) {
      const m = String((e as Error).message)
      setError(t(m.includes('rate_limited') ? 'path.errRate' : 'path.errGeneric'))
      setBusy(false)
    }
  }

  if (!options.length) return <div className="card elev-sm" data-path-top style={{ padding: 20 }}>{t('path.top')}</div>
  return (
    <div className="card elev-sm" data-path-setup style={{ padding: 20, gap: 18 }}>
      <div>
        <div style={{ fontSize: 20, fontWeight: 500 }}>{t('path.setupTitle')}</div>
        <p className="card-meta" style={{ maxWidth: 520, margin: '6px 0 0' }}>{t('path.setupIntro', { level: user.level })}</p>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: 13, fontWeight: 500 }}>{t('path.wantLevel')}</div>
        <div role="group" aria-label={t('path.wantLevel')} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {options.map((l) => <button key={l} type="button" data-path-target={l} aria-pressed={target === l} disabled={busy} onClick={() => setTarget(l)} style={chip(target === l)}>{l} · {t(`level.${l}` as Key)}</button>)}
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: 13, fontWeight: 500 }}>{t('path.minutesDay')}</div>
        <div role="group" aria-label={t('path.minutesDay')} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {MINUTE_CHOICES.map((m) => <button key={m} type="button" data-path-minutes={m} aria-pressed={minutes === m} disabled={busy} onClick={() => setMinutes(m)} style={chip(minutes === m)}>{t('common.min', { n: m })}</button>)}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-primary" data-path-make disabled={busy} onClick={make}><i className="ph ph-path" />{busy ? t('path.writing') : t(path ? 'path.remake' : 'path.make')}</button>
        {onCancel && <button type="button" className="btn btn-ghost" data-path-cancel disabled={busy} onClick={onCancel}>{t('path.cancel')}</button>}
        {busy && <span className="card-meta" role="status">{t('path.wait')}</span>}
      </div>
      {error && <div role="alert" data-path-error style={{ color: 'var(--color-danger)', fontSize: 13 }}>{error}</div>}
    </div>
  )
}

function Stage({ st, open, onToggle, onScenario }: { st: PathStage; open: boolean; onToggle: () => void; onScenario: (id: string) => void }) {
  const { t } = useI18n()
  const color = st.state === 'done' ? 'var(--color-neutral-400)' : st.state === 'current' ? A : 'var(--color-neutral-500)'
  return (
    <div data-path-stage={st.level} data-state={st.state} className="card elev-sm" style={{ padding: 16, gap: 10, boxShadow: st.state === 'current' ? 'inset 0 0 0 1.5px var(--color-accent)' : undefined }}>
      <button type="button" aria-expanded={open} onClick={onToggle} style={{ display: 'flex', alignItems: 'center', gap: 12, background: 'none', border: 0, padding: 0, cursor: 'pointer', color: 'inherit', fontFamily: 'var(--font-body)', textAlign: 'left', width: '100%' }}>
        <span style={{ width: 40, height: 40, borderRadius: '50%', display: 'grid', placeItems: 'center', fontWeight: 600, color, boxShadow: `inset 0 0 0 2px ${color}`, flex: 'none' }}>{st.state === 'done' ? <i className="ph ph-check" /> : st.level}</span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: 16, fontWeight: 500 }}>{st.title}</span>
          <span className="card-meta">{st.level} · {t('path.stageWeeks', { n: st.weeks })} · {t(`path.state.${st.state}` as Key)}</span>
        </span>
        <i className={`ph ${open ? 'ph-caret-up' : 'ph-caret-down'}`} />
      </button>
      {st.state === 'current' && <div style={{ height: 4, borderRadius: 2, background: 'var(--color-neutral-800)' }}><div data-path-percent={st.percent} style={{ width: `${st.percent}%`, height: '100%', borderRadius: 2, background: A }} /></div>}
      {open && (
        <div data-path-stage-body style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontSize: 14 }}>{st.focus}</div>
          {st.tips.length > 0 && <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.5 }}>{st.tips.map((tip, i) => <li key={i}>{tip}</li>)}</ul>}
          {st.scenarios.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div className="card-meta" style={{ fontWeight: 500 }}>{t('path.scenarios')}</div>
              {st.scenarios.map((s) => (
                <button key={s.id} type="button" data-path-scenario={s.id} data-done={s.done} className="btn btn-ghost" onClick={() => onScenario(s.id)} style={{ justifyContent: 'flex-start', gap: 8 }}>
                  <i className={`ph ${s.done ? 'ph-check-circle' : 'ph-circle'}`} style={{ color: s.done ? A : undefined }} />{s.title}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** The personal learning path: where you are and where you want to go, what to do today, and the stages in between. */
export default function LearningPath({ backend, user, onStart, go }: { backend: Backend; user: User; onStart: (s: Scenario) => void; go: (to: PathGo) => void }) {
  const { t } = useI18n()
  const load = useLoad(() => backend.learningPath())
  const scen = useLoad(() => backend.scenarios())
  const [path, setPath] = useState<Path | null | undefined>(undefined) // set once the learner has made or removed one in this visit
  const [editing, setEditing] = useState(false)
  const [openStage, setOpenStage] = useState<string | null>(null)
  const scenarios = scen.data ?? []
  const title = useTaskTitle(scenarios)
  const goTask = useGoTask(scenarios, onStart, go)

  if (!load.data) return <Pending error={load.error} reload={load.reload} />
  const p = path === undefined ? load.data.path : path
  const made = (x: Path | null) => (setPath(x), setEditing(false), setOpenStage(null))

  async function remove() {
    await backend.removePath()
    made(null)
  }

  const header = (
    <div>
      <h6 style={{ color: A, margin: '0 0 8px' }}>{t('path.kicker')}</h6>
      <h1 style={{ margin: 0 }}>{t('path.title')}</h1>
    </div>
  )

  if (!p || editing) {
    return <div data-path style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>{header}<Setup backend={backend} user={user} path={p} onMade={made} onCancel={p ? () => setEditing(false) : undefined} /></div>
  }

  const open = openStage ?? p.stages.find((s) => s.state === 'current')?.level ?? null
  const planned = p.today.reduce((n, x) => n + x.minutes, 0)
  const todo = p.today.filter((x) => x.done === false).length
  const stageScenario = (id: string) => { const s = scenarios.find((x) => x.id === id); if (s) onStart(s) }

  return (
    <div data-path style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {header}
      <div className="card elev-sm" data-path-summary style={{ padding: 20, gap: 14, background: 'linear-gradient(135deg,var(--color-accent-900),var(--color-surface) 70%)' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
          <span data-path-route style={{ fontSize: 36, fontWeight: 500, letterSpacing: '-.02em' }}>{p.start_level} → {p.target_level}</span>
          <span className="card-meta" data-path-weeks>{t('path.weeks', { n: p.weeks })} · {t('path.perDay', { n: p.minutes })}</span>
        </div>
        <p data-path-text style={{ margin: 0, fontSize: 15, lineHeight: 1.55, maxWidth: 640 }}>{p.summary}</p>
        {p.coach_note && <p style={{ margin: 0, fontSize: 13, color: 'var(--color-accent-300)' }}>{p.coach_note}</p>}
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="tag tag-neutral" data-path-source={p.source}><i className={`ph ${p.source === 'llm' ? 'ph-sparkle' : 'ph-list-checks'}`} style={{ marginRight: 4 }} />{t(p.source === 'llm' ? 'path.byAi' : 'path.byRules')}</span>
          <button type="button" className="btn btn-ghost" data-path-change onClick={() => setEditing(true)}><i className="ph ph-sliders-horizontal" />{t('path.change')}</button>
          <button type="button" className="btn btn-ghost" data-path-remove onClick={remove}><i className="ph ph-trash" />{t('path.remove')}</button>
        </div>
      </div>

      {p.reached ? (
        <div className="card elev-sm" data-path-reached style={{ padding: 20, gap: 10 }}>
          <div style={{ fontSize: 18, fontWeight: 500 }}>{t('path.reached', { level: p.target_level })}</div>
          <button type="button" className="btn btn-primary" data-path-next style={{ alignSelf: 'flex-start' }} onClick={() => setEditing(true)}>{t('path.newGoal')}</button>
        </div>
      ) : (
        <div className="card elev-sm" data-path-today style={{ padding: '16px 20px', gap: 4 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap', paddingBottom: 8 }}>
            <div style={{ fontSize: 18, fontWeight: 500 }}>{t('path.today')}</div>
            <span className="card-meta" data-path-planned>{todo === 0 ? t('path.allDone') : t('path.planned', { n: planned })}</span>
          </div>
          {p.today.map((task) => <TaskRow key={task.kind} task={task} title={title(task)} onGo={() => goTask(task)} />)}
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h4 style={{ margin: 0 }}>{t('path.stages')}</h4>
        {p.stages.map((st) => <Stage key={st.level} st={st} open={open === st.level} onToggle={() => setOpenStage(open === st.level ? '' : st.level)} onScenario={stageScenario} />)}
      </div>
    </div>
  )
}

/** The Home page card: today's tasks of the learner's path, or an invitation to make one. Says nothing when the path cannot be read. */
export function PathToday({ backend, onStart, go, goPath }: { backend: Backend; onStart: (s: Scenario) => void; go: (to: PathGo) => void; goPath: () => void }) {
  const { t } = useI18n()
  const load = useLoad(() => backend.learningPath())
  const scen = useLoad(() => backend.scenarios())
  const scenarios = scen.data ?? []
  const title = useTaskTitle(scenarios)
  const goTask = useGoTask(scenarios, onStart, go)
  if (!load.data) return null
  const p = load.data.path
  if (!p) {
    return (
      <div className="card elev-sm" data-home-path-cta style={{ padding: 20, gap: 10 }}>
        <div className="card-kicker">{t('path.kicker')}</div>
        <div style={{ fontSize: 18, fontWeight: 500 }}>{t('path.ctaTitle')}</div>
        <p className="card-meta" style={{ margin: 0, maxWidth: 520 }}>{t('path.ctaBody')}</p>
        <button type="button" className="btn btn-primary" data-home-path-make onClick={goPath} style={{ alignSelf: 'flex-start' }}><i className="ph ph-path" />{t('path.make')}</button>
      </div>
    )
  }
  const todo = p.today.filter((x) => x.done === false).length
  return (
    <div className="card elev-sm" data-home-path style={{ padding: '16px 20px', gap: 4 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap', paddingBottom: 8 }}>
        <div><div className="card-kicker">{t('path.today')}</div><div style={{ fontSize: 13 }} className="card-meta">{p.start_level} → {p.target_level} · {todo === 0 ? t('path.allDone') : t('path.planned', { n: p.today.reduce((n, x) => n + x.minutes, 0) })}</div></div>
        <button type="button" className="btn btn-ghost" data-home-path-open onClick={goPath}>{t('path.open')} <i className="ph ph-arrow-right" /></button>
      </div>
      {p.reached ? <div className="card-meta">{t('path.reached', { level: p.target_level })}</div> : p.today.map((task) => <TaskRow key={task.kind} task={task} title={title(task)} onGo={() => goTask(task)} />)}
    </div>
  )
}

import { useEffect, useState, type FormEvent } from 'react'
import type { Backend } from '../backend'
import { useI18n, type Key } from '../i18n'
import Modal from '../ui/Modal'
import type { AdminScenario, AdminScenarioInput, Level } from '../types'

const LEVELS: Level[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']
const PROBLEM: Record<string, Key> = { scenario_builtin: 'adm.sBuiltinNoDelete', scenario_in_use: 'adm.sUsedNoDelete' }
const problemOf = (err: unknown): Key => {
  const m = String((err as Error).message ?? '')
  return PROBLEM[Object.keys(PROBLEM).find((k) => m.includes(k)) ?? ''] ?? 'adm.failed'
}

/** The practice scenarios: add, edit, hide or show, and delete (only one nobody has practised and that is not built in). */
export default function Scenarios({ backend }: { backend: Backend }) {
  const { t } = useI18n()
  const [rows, setRows] = useState<AdminScenario[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [query, setQuery] = useState('')
  const [level, setLevel] = useState<Level | ''>('')
  const [editing, setEditing] = useState<AdminScenario | 'new' | null>(null)
  useEffect(() => { backend.adminScenarios().then(setRows, () => setFailed(true)) }, [backend])
  if (failed) return <p role="alert" style={{ color: 'var(--color-danger)' }}>{t('adm.failed')}</p>
  if (!rows) return <p className="card-meta">{t('common.loading')}</p>
  const words = query.trim().toLowerCase()
  const shown = rows.filter((s) => (!level || s.level === level) && (!words || `${s.title} ${s.title_vi}`.toLowerCase().includes(words)))
  const put = (s: AdminScenario) => setRows((r) => (r!.some((x) => x.id === s.id) ? r!.map((x) => (x.id === s.id ? s : x)) : [...r!, s].sort((a, b) => a.level.localeCompare(b.level) || a.title.localeCompare(b.title))))
  return (
    <div data-admin-scenarios style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input data-scenario-search className="input" type="search" value={query} placeholder={t('adm.sSearch')} aria-label={t('adm.sSearch')} onChange={(e) => setQuery(e.target.value)} style={{ maxWidth: 320 }} />
        <select className="input" aria-label={t('adm.cLevel')} value={level} onChange={(e) => setLevel(e.target.value as Level | '')} style={{ width: 'auto' }}>
          <option value="">{t('adm.all')}</option>
          {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
        </select>
        <button type="button" className="btn btn-primary" data-scenario-add onClick={() => setEditing('new')} style={{ marginLeft: 'auto' }}><i className="ph ph-plus" />{t('adm.sAdd')}</button>
      </div>
      <div className="card-meta">{t('adm.sTotal', { n: shown.length })}</div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ textAlign: 'left', color: 'var(--color-neutral-400)' }}>
              {(['adm.sTitle', 'adm.cLevel', 'adm.sMinutes', 'adm.sSessions'] as Key[]).map((k) => <th key={k} style={{ padding: '6px 8px', fontWeight: 500 }}>{t(k)}</th>)}
              <th />
            </tr>
          </thead>
          <tbody>
            {shown.map((s) => (
              <tr key={s.id} data-scenario-row={s.id} data-active={s.active} style={{ borderTop: '1px solid var(--color-divider)', opacity: s.active ? 1 : 0.6 }}>
                <td style={{ padding: '8px' }}>{s.title}{!s.active && <span className="tag tag-neutral" style={{ marginLeft: 6 }}>{t('adm.sHidden')}</span>}{s.builtin && <span className="tag tag-accent" style={{ marginLeft: 6 }}>{t('adm.sBuiltin')}</span>}<div className="card-meta">{s.title_vi}</div></td>
                <td style={{ padding: '8px' }}>{s.level}</td>
                <td style={{ padding: '8px' }}>{s.minutes}</td>
                <td style={{ padding: '8px' }}>{s.sessions}</td>
                <td style={{ padding: '8px', textAlign: 'right' }}><button type="button" className="btn btn-secondary" data-scenario-edit onClick={() => setEditing(s)}>{t('adm.edit')}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && <Editor backend={backend} scenario={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={(s) => (put(s), setEditing(null))} onHidden={(s) => (put(s), setEditing(s))} onDeleted={(id) => (setRows((r) => r!.filter((x) => x.id !== id)), setEditing(null))} />}
    </div>
  )
}

const lines = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean)

function Editor({ backend, scenario, onClose, onSaved, onHidden, onDeleted }: { backend: Backend; scenario: AdminScenario | null; onClose: () => void; onSaved: (s: AdminScenario) => void; onHidden: (s: AdminScenario) => void; onDeleted: (id: string) => void }) {
  const { t } = useI18n()
  const [f, setF] = useState({
    title: scenario?.title ?? '', level: scenario?.level ?? ('A1' as Level), minutes: String(scenario?.minutes ?? 8),
    description: scenario?.description ?? '', goal: scenario?.goal ?? '', opener: scenario?.opener ?? '',
    targets: (scenario?.targets ?? []).join('\n'), replies: (scenario?.replies ?? []).join('\n'),
    title_vi: scenario?.title_vi ?? '', description_vi: scenario?.description_vi ?? '', goal_vi: scenario?.goal_vi ?? '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Key | null>(null)
  const [sure, setSure] = useState(false) // deleting takes a second press

  const targets = lines(f.targets)
  const replies = lines(f.replies)
  const minutes = Number(f.minutes)
  const ok = f.title.trim().length >= 3 && [f.description, f.goal, f.opener].every((v) => v.trim()) && Number.isInteger(minutes) && minutes >= 3 && minutes <= 30
    && targets.length >= 1 && targets.length <= 8 && targets.every((w) => w.length <= 60) && replies.length <= 10 && replies.every((r) => r.length <= 500)

  async function run(send: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await send()
    } catch (err) {
      setError(problemOf(err))
    } finally {
      setBusy(false)
    }
  }
  function save(e: FormEvent) {
    e.preventDefault()
    const body: AdminScenarioInput = { ...f, minutes, targets, replies }
    void run(async () => onSaved(await (scenario ? backend.adminEditScenario(scenario.id, body) : backend.adminAddScenario(body))))
  }

  const field = (name: 'title' | 'title_vi' | 'description' | 'description_vi' | 'goal' | 'goal_vi' | 'opener' | 'targets' | 'replies', label: Key, rows = 1, max?: number) => (
    <div className="field">
      <label htmlFor={`sc-${name}`}>{t(label)}</label>
      {rows > 1
        ? <textarea id={`sc-${name}`} data-field={name} className="input" rows={rows} maxLength={max} value={f[name]} onChange={(e) => setF({ ...f, [name]: e.target.value })} />
        : <input id={`sc-${name}`} data-field={name} className="input" maxLength={max} value={f[name]} onChange={(e) => setF({ ...f, [name]: e.target.value })} />}
    </div>
  )

  return (
    <Modal title={t(scenario ? 'adm.sEditTitle' : 'adm.sAdd')} onClose={onClose} width={600}>
      <form data-scenario-editor onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {field('title', 'adm.sTitle', 1, 120)}
        <div style={{ display: 'flex', gap: 12 }}>
          <div className="field">
            <label htmlFor="sc-level">{t('adm.cLevel')}</label>
            <select id="sc-level" data-field="level" className="input" value={f.level} onChange={(e) => setF({ ...f, level: e.target.value as Level })}>{LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}</select>
          </div>
          <div className="field">
            <label htmlFor="sc-minutes">{t('adm.sMinutes')} (3–30)</label>
            <input id="sc-minutes" data-field="minutes" className="input" type="number" min={3} max={30} value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} />
          </div>
        </div>
        {field('description', 'adm.sDescription', 2, 500)}
        {field('goal', 'adm.sGoal', 2, 500)}
        {field('opener', 'adm.sOpener', 2, 500)}
        {field('targets', 'adm.sTargets', 4)}
        {field('replies', 'adm.sReplies', 3)}
        <div className="card-meta">{t('adm.sViHint')}</div>
        {field('title_vi', 'adm.sTitleVi', 1, 120)}
        {field('description_vi', 'adm.sDescriptionVi', 2, 500)}
        {field('goal_vi', 'adm.sGoalVi', 2, 500)}
        {error && <div role="alert" style={{ fontSize: 13, color: 'var(--color-danger)' }}>{t(error)}</div>}
        <button type="submit" className="btn btn-primary" data-scenario-save disabled={busy || !ok} style={{ alignSelf: 'flex-start' }}>{t('adm.save')}</button>
        {scenario && (
          <>
            <hr style={{ border: 0, borderTop: '1px solid var(--color-divider)', width: '100%' }} />
            <div className="card-meta">{t('adm.sHideHint')}</div>
            <button type="button" className="btn btn-secondary" data-scenario-hide disabled={busy} style={{ alignSelf: 'flex-start' }} onClick={() => run(async () => onHidden(await backend.adminShowScenario(scenario.id, !scenario.active)))}><i className={`ph ${scenario.active ? 'ph-eye-slash' : 'ph-eye'}`} />{t(scenario.active ? 'adm.sHide' : 'adm.sShow')}</button>
            {scenario.builtin || scenario.sessions > 0
              ? <div className="card-meta">{t(scenario.builtin ? 'adm.sBuiltinNoDelete' : 'adm.sUsedNoDelete')}</div>
              : <button type="button" className="btn btn-ghost" data-scenario-delete disabled={busy} style={{ alignSelf: 'flex-start', color: 'var(--color-danger)' }} onClick={() => (sure ? void run(async () => (await backend.adminDeleteScenario(scenario.id), onDeleted(scenario.id))) : setSure(true))}><i className="ph ph-trash" />{t(sure ? 'adm.sDeleteSure' : 'adm.sDelete')}</button>}
          </>
        )}
      </form>
    </Modal>
  )
}

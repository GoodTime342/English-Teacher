import { useCallback, useEffect, useState, type FormEvent } from 'react'
import type { Backend } from '../backend'
import { useI18n, type Key } from '../i18n'
import Modal from '../ui/Modal'
import type { AdminPersonaInput, AdminPersonaProfile } from '../types'

const BANDS = ['under_18', 'adult', 'senior', 'unknown'] as const
const CONTEXTS = ['ask_repeat', 'ask_question', 'silence', 'next_step'] as const
const BAND: Record<(typeof BANDS)[number], Key> = { under_18: 'adm.tUnder18', adult: 'adm.tAdult', senior: 'adm.tSenior', unknown: 'adm.tUnknown' }
const CONTEXT: Record<(typeof CONTEXTS)[number], Key> = { ask_repeat: 'adm.tAskRepeat', ask_question: 'adm.tAskQuestion', silence: 'adm.tSilence', next_step: 'adm.tNextStep' }
const PROBLEM: Record<string, Key> = { teacher_default: 'adm.tDefaultLocked', teacher_builtin: 'adm.tBuiltinNoDelete', teacher_in_use: 'adm.tUsedNoDelete', placeholder_invalid: 'adm.tBadPlaceholder', filler_count: 'adm.tFillerCount' }
const problemOf = (err: unknown): Key => {
  const m = String((err as Error).message ?? '')
  return PROBLEM[Object.keys(PROBLEM).find((k) => m.includes(k)) ?? ''] ?? 'adm.failed'
}
const lines = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean)

/** The teachers' profiles: add, edit, publish or take back, and delete (only one added here that nobody has chatted with). */
export default function Personas({ backend }: { backend: Backend }) {
  const { t } = useI18n()
  const [rows, setRows] = useState<AdminPersonaProfile[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [editing, setEditing] = useState<AdminPersonaProfile | 'new' | null>(null)
  const load = useCallback(() => backend.adminPersonas().then(setRows, () => setFailed(true)), [backend])
  useEffect(() => { void load() }, [load])
  if (failed) return <p role="alert" style={{ color: 'var(--color-danger)' }}>{t('adm.failed')}</p>
  if (!rows) return <p className="card-meta">{t('common.loading')}</p>
  return (
    <div data-admin-personas style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <div className="card-meta">{t('adm.tTotal', { n: rows.filter((r) => r.status === 'published').length })}</div>
        <button type="button" className="btn btn-primary" data-persona-add onClick={() => setEditing('new')} style={{ marginLeft: 'auto' }}><i className="ph ph-plus" />{t('adm.tAdd')}</button>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ textAlign: 'left', color: 'var(--color-neutral-400)' }}>
              {(['adm.cName', 'adm.tDescription', 'adm.tLearners'] as Key[]).map((k) => <th key={k} style={{ padding: '6px 8px', fontWeight: 500 }}>{t(k)}</th>)}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} data-persona-row={r.id} data-status={r.status} style={{ borderTop: '1px solid var(--color-divider)', opacity: r.status === 'published' ? 1 : 0.6 }}>
                <td style={{ padding: '8px', whiteSpace: 'nowrap' }}>{r.name}{r.status !== 'published' && <span className="tag tag-neutral" style={{ marginLeft: 6 }}>{t('adm.tDraft')}</span>}{r.default && <span className="tag tag-accent" style={{ marginLeft: 6 }}>{t('adm.tDefault')}</span>}</td>
                <td style={{ padding: '8px' }}>{r.description_vi}</td>
                <td style={{ padding: '8px' }}>{r.learners}</td>
                <td style={{ padding: '8px', textAlign: 'right' }}><button type="button" className="btn btn-secondary" data-persona-edit onClick={() => setEditing(r)}>{t('adm.edit')}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && <Editor backend={backend} teacher={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onDone={() => (setEditing(null), void load())} />}
    </div>
  )
}

function Editor({ backend, teacher, onClose, onDone }: { backend: Backend; teacher: AdminPersonaProfile | null; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n()
  const [f, setF] = useState({
    name: teacher?.name ?? '', gender: teacher?.gender ?? ('female' as const), age_band: teacher?.age_band ?? ('adult' as const),
    personality: teacher?.personality ?? '', description_vi: teacher?.description_vi ?? '',
    switch_greeting: teacher?.switch_greeting ?? 'Chào {learner}, {teacher} là {name} đây.',
    address: Object.fromEntries(BANDS.map((b) => [b, teacher?.address[b] ?? { teacher: 'mình', learner: 'bạn' }])) as AdminPersonaInput['address'],
    fillers: Object.fromEntries(CONTEXTS.map((c) => [c, (teacher?.fillers[c] ?? []).join('\n')])) as Record<(typeof CONTEXTS)[number], string>,
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Key | null>(null)
  const [sure, setSure] = useState(false) // deleting takes a second press
  const countOk = CONTEXTS.every((c) => { const n = lines(f.fillers[c]).length; return n === 0 || (n >= 3 && n <= 5) })
  const ok = [f.name, f.personality, f.switch_greeting].every((v) => v.trim()) && BANDS.every((b) => f.address[b].teacher.trim() && f.address[b].learner.trim()) && countOk

  async function run(send: () => Promise<unknown>) {
    setBusy(true)
    setError(null)
    try {
      await send()
      onDone()
    } catch (err) {
      setError(problemOf(err))
      setBusy(false)
    }
  }
  function save(e: FormEvent) {
    e.preventDefault()
    const body: AdminPersonaInput = { ...f, fillers: Object.fromEntries(CONTEXTS.map((c) => [c, lines(f.fillers[c])])) }
    void run(() => (teacher ? backend.adminEditPersona(teacher.id, body) : backend.adminAddPersona(body)))
  }
  const text = (name: 'name' | 'description_vi' | 'personality' | 'switch_greeting', label: Key, max: number, rows = 1) => (
    <div className="field">
      <label htmlFor={`p-${name}`}>{t(label)}</label>
      {rows > 1
        ? <textarea id={`p-${name}`} data-field={name} className="input" rows={rows} maxLength={max} value={f[name]} onChange={(e) => setF({ ...f, [name]: e.target.value })} />
        : <input id={`p-${name}`} data-field={name} className="input" maxLength={max} value={f[name]} onChange={(e) => setF({ ...f, [name]: e.target.value })} />}
    </div>
  )

  return (
    <Modal title={t(teacher ? 'adm.tEditTitle' : 'adm.tAdd')} onClose={onClose} width={620}>
      <form data-persona-editor onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {teacher && !teacher.added_here && <div className="card-meta">{t('adm.tSeedWarning')}</div>}
        {text('name', 'adm.cName', 80)}
        <div style={{ display: 'flex', gap: 12 }}>
          <div className="field">
            <label htmlFor="p-gender">{t('adm.tGender')}</label>
            <select id="p-gender" data-field="gender" className="input" value={f.gender} onChange={(e) => setF({ ...f, gender: e.target.value as 'female' | 'male' })}>
              <option value="female">{t('adm.tFemale')}</option>
              <option value="male">{t('adm.tMale')}</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="p-age">{t('adm.tAge')}</label>
            <select id="p-age" data-field="age_band" className="input" value={f.age_band} onChange={(e) => setF({ ...f, age_band: e.target.value as (typeof BANDS)[number] })}>{BANDS.map((b) => <option key={b} value={b}>{t(BAND[b])}</option>)}</select>
          </div>
        </div>
        {text('description_vi', 'adm.tDescription', 500, 2)}
        {text('personality', 'adm.tPersonality', 2000, 4)}
        <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <legend className="card-meta" style={{ marginBottom: 6 }}>{t('adm.tAddress')}</legend>
          {BANDS.map((b) => (
            <div key={b} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <span style={{ fontSize: 13, width: 110 }}>{t(BAND[b])}</span>
              {(['teacher', 'learner'] as const).map((who) => <input key={who} data-address={`${b}-${who}`} className="input" maxLength={20} value={f.address[b][who]} placeholder={t(who === 'teacher' ? 'adm.tSelf' : 'adm.tCalls')} aria-label={`${t(BAND[b])}: ${t(who === 'teacher' ? 'adm.tSelf' : 'adm.tCalls')}`} onChange={(e) => setF({ ...f, address: { ...f.address, [b]: { ...f.address[b], [who]: e.target.value } } })} style={{ flex: 1, minWidth: 0 }} />)}
            </div>
          ))}
        </fieldset>
        <div className="card-meta">{t('adm.tPlaceholders')}</div>
        {text('switch_greeting', 'adm.tGreeting', 500, 2)}
        {CONTEXTS.map((c) => (
          <div key={c} className="field">
            <label htmlFor={`p-${c}`}>{t(CONTEXT[c])}</label>
            <textarea id={`p-${c}`} data-field={c} className="input" rows={3} value={f.fillers[c]} onChange={(e) => setF({ ...f, fillers: { ...f.fillers, [c]: e.target.value } })} />
          </div>
        ))}
        {!countOk && <div role="alert" style={{ fontSize: 13, color: 'var(--color-danger)' }}>{t('adm.tFillerCount')}</div>}
        {error && <div role="alert" style={{ fontSize: 13, color: 'var(--color-danger)' }}>{t(error)}</div>}
        <button type="submit" className="btn btn-primary" data-persona-save disabled={busy || !ok} style={{ alignSelf: 'flex-start' }}>{t('adm.save')}</button>
        {teacher && (
          <>
            <hr style={{ border: 0, borderTop: '1px solid var(--color-divider)', width: '100%' }} />
            <div className="card-meta">{t(teacher.default ? 'adm.tDefaultLocked' : 'adm.tPublishHint')}</div>
            {!(teacher.default && teacher.status === 'published') && <button type="button" className="btn btn-secondary" data-persona-publish disabled={busy} style={{ alignSelf: 'flex-start' }} onClick={() => run(() => backend.adminPublishPersona(teacher.id, teacher.status !== 'published'))}><i className={`ph ${teacher.status === 'published' ? 'ph-eye-slash' : 'ph-eye'}`} />{t(teacher.status === 'published' ? 'adm.tUnpublish' : 'adm.tPublish')}</button>}
            {!teacher.default && (!teacher.added_here || teacher.chats > 0
              ? <div className="card-meta">{t(teacher.added_here ? 'adm.tUsedNoDelete' : 'adm.tBuiltinNoDelete')}</div>
              : <button type="button" className="btn btn-ghost" data-persona-delete disabled={busy} style={{ alignSelf: 'flex-start', color: 'var(--color-danger)' }} onClick={() => (sure ? void run(() => backend.adminDeletePersona(teacher.id)) : setSure(true))}><i className="ph ph-trash" />{t(sure ? 'adm.sDeleteSure' : 'adm.sDelete')}</button>)}
          </>
        )}
      </form>
    </Modal>
  )
}

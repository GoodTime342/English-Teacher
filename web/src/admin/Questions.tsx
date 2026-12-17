import { useCallback, useEffect, useState, type FormEvent } from 'react'
import type { Backend } from '../backend'
import { useI18n, type Key } from '../i18n'
import Modal from '../ui/Modal'
import type { AdminQuestion, AdminQuestionInput, Level } from '../types'

const LEVELS: Level[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']
const PROBLEM: Record<string, Key> = { question_builtin: 'adm.qBuiltinNoDelete', last_question: 'adm.qLast' }
const problemOf = (err: unknown): Key => {
  const m = String((err as Error).message ?? '')
  return PROBLEM[Object.keys(PROBLEM).find((k) => m.includes(k)) ?? ''] ?? 'adm.failed'
}

/** The placement test, in the order it is asked: add, edit, hide or show, and delete (a built-in question can only be hidden). */
export default function Questions({ backend }: { backend: Backend }) {
  const { t } = useI18n()
  const [rows, setRows] = useState<AdminQuestion[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [editing, setEditing] = useState<AdminQuestion | 'new' | null>(null)
  const load = useCallback(() => backend.adminQuestions().then(setRows, () => setFailed(true)), [backend])
  useEffect(() => { void load() }, [load])
  if (failed) return <p role="alert" style={{ color: 'var(--color-danger)' }}>{t('adm.failed')}</p>
  if (!rows) return <p className="card-meta">{t('common.loading')}</p>
  return (
    <div data-admin-questions style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <div className="card-meta">{t('adm.qTotal', { n: rows.filter((q) => q.active).length })}</div>
        <button type="button" className="btn btn-primary" data-question-add onClick={() => setEditing('new')} style={{ marginLeft: 'auto' }}><i className="ph ph-plus" />{t('adm.qAdd')}</button>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ textAlign: 'left', color: 'var(--color-neutral-400)' }}>
              {(['adm.cLevel', 'adm.qPrompt', 'adm.qAnswer'] as Key[]).map((k) => <th key={k} style={{ padding: '6px 8px', fontWeight: 500 }}>{t(k)}</th>)}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((q) => (
              <tr key={q.id} data-question-row={q.id} data-active={q.active} style={{ borderTop: '1px solid var(--color-divider)', opacity: q.active ? 1 : 0.6 }}>
                <td style={{ padding: '8px' }}>{q.level}</td>
                <td style={{ padding: '8px' }}>{q.prompt}{!q.active && <span className="tag tag-neutral" style={{ marginLeft: 6 }}>{t('adm.sHidden')}</span>}{q.builtin && <span className="tag tag-accent" style={{ marginLeft: 6 }}>{t('adm.sBuiltin')}</span>}</td>
                <td style={{ padding: '8px' }}>{q.options[q.answer]}</td>
                <td style={{ padding: '8px', textAlign: 'right' }}><button type="button" className="btn btn-secondary" data-question-edit onClick={() => setEditing(q)}>{t('adm.edit')}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && <Editor backend={backend} question={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onDone={() => (setEditing(null), void load())} />}
    </div>
  )
}

function Editor({ backend, question, onClose, onDone }: { backend: Backend; question: AdminQuestion | null; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n()
  const [f, setF] = useState<AdminQuestionInput>({ level: question?.level ?? 'A1', prompt: question?.prompt ?? '', options: question?.options ?? ['', '', '', ''], answer: question?.answer ?? 0 })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Key | null>(null)
  const [sure, setSure] = useState(false) // deleting takes a second press
  const options = f.options.map((o) => o.trim().toLowerCase())
  const repeated = options.every(Boolean) && new Set(options).size !== options.length
  const ok = f.prompt.trim() !== '' && options.every(Boolean) && !repeated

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
    void run(() => (question ? backend.adminEditQuestion(question.id, f) : backend.adminAddQuestion(f)))
  }

  return (
    <Modal title={t(question ? 'adm.qEditTitle' : 'adm.qAdd')} onClose={onClose} width={520}>
      <form data-question-editor onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="field">
          <label htmlFor="q-level">{t('adm.cLevel')}</label>
          <select id="q-level" data-field="level" className="input" value={f.level} onChange={(e) => setF({ ...f, level: e.target.value as Level })}>{LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}</select>
        </div>
        <div className="field">
          <label htmlFor="q-prompt">{t('adm.qPrompt')}</label>
          <textarea id="q-prompt" data-field="prompt" className="input" rows={2} maxLength={500} value={f.prompt} onChange={(e) => setF({ ...f, prompt: e.target.value })} />
        </div>
        <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <legend className="card-meta" style={{ marginBottom: 6 }}>{t('adm.qOptions')}</legend>
          {f.options.map((o, i) => (
            <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="radio" name="q-answer" checked={f.answer === i} onChange={() => setF({ ...f, answer: i })} aria-label={t('adm.qRight', { n: i + 1 })} />
              <input data-option={i} className="input" maxLength={200} value={o} aria-label={t('adm.qOption', { n: i + 1 })} onChange={(e) => setF({ ...f, options: f.options.map((x, k) => (k === i ? e.target.value : x)) })} style={{ flex: 1 }} />
            </div>
          ))}
        </fieldset>
        {repeated && <div role="alert" style={{ fontSize: 13, color: 'var(--color-danger)' }}>{t('adm.qRepeated')}</div>}
        {error && <div role="alert" style={{ fontSize: 13, color: 'var(--color-danger)' }}>{t(error)}</div>}
        <button type="submit" className="btn btn-primary" data-question-save disabled={busy || !ok} style={{ alignSelf: 'flex-start' }}>{t('adm.save')}</button>
        {question && (
          <>
            <hr style={{ border: 0, borderTop: '1px solid var(--color-divider)', width: '100%' }} />
            <button type="button" className="btn btn-secondary" data-question-hide disabled={busy} style={{ alignSelf: 'flex-start' }} onClick={() => run(() => backend.adminShowQuestion(question.id, !question.active))}><i className={`ph ${question.active ? 'ph-eye-slash' : 'ph-eye'}`} />{t(question.active ? 'adm.qHide' : 'adm.sShow')}</button>
            {question.builtin
              ? <div className="card-meta">{t('adm.qBuiltinNoDelete')}</div>
              : <button type="button" className="btn btn-ghost" data-question-delete disabled={busy} style={{ alignSelf: 'flex-start', color: 'var(--color-danger)' }} onClick={() => (sure ? void run(() => backend.adminDeleteQuestion(question.id)) : setSure(true))}><i className="ph ph-trash" />{t(sure ? 'adm.sDeleteSure' : 'adm.sDelete')}</button>}
          </>
        )}
      </form>
    </Modal>
  )
}

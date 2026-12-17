import { useCallback, useEffect, useState, type FormEvent } from 'react'
import type { Backend } from '../backend'
import { useI18n, type Key } from '../i18n'
import Modal from '../ui/Modal'
import type { AdminWord, AdminWordInput } from '../types'

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']
const POS = ['noun', 'verb', 'adjective', 'adverb', 'pronoun', 'preposition', 'conjunction', 'determiner', 'interjection', 'phrase']
const PROBLEM: Record<string, Key> = { word_exists: 'adm.wExists', word_invalid: 'adm.wInvalid', pos_invalid: 'adm.wPosInvalid', word_builtin: 'adm.wBuiltinLocked', word_in_use: 'adm.wUsedNoDelete' }
const problemOf = (err: unknown): Key => {
  const m = String((err as Error).message ?? '')
  return PROBLEM[Object.keys(PROBLEM).find((k) => m.includes(k)) ?? ''] ?? 'adm.failed'
}

/** The shared word list, a page at a time: add, edit, and delete (only a word no learner has and that the app does not write itself). */
export default function Words({ backend }: { backend: Backend }) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [q, setQ] = useState('') // what is searched for: the query after the typing stops
  const [level, setLevel] = useState('')
  const [rows, setRows] = useState<AdminWord[]>([])
  const [total, setTotal] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)
  const [editing, setEditing] = useState<AdminWord | 'new' | null>(null)
  useEffect(() => {
    const id = window.setTimeout(() => setQ(query.trim()), 300)
    return () => window.clearTimeout(id)
  }, [query])
  const load = useCallback((offset: number) => backend.adminWords(offset, q, level).then((p) => (setTotal(p.total), setRows((r) => (offset ? [...r, ...p.items] : p.items)), setFailed(false)), () => setFailed(true)), [backend, q, level])
  useEffect(() => { void load(0) }, [load])
  if (failed) return <p role="alert" style={{ color: 'var(--color-danger)' }}>{t('adm.failed')}</p>
  return (
    <div data-admin-words style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input data-word-search className="input" type="search" value={query} placeholder={t('adm.wSearch')} aria-label={t('adm.wSearch')} onChange={(e) => setQuery(e.target.value)} style={{ maxWidth: 320 }} />
        <select className="input" aria-label={t('adm.cLevel')} value={level} onChange={(e) => setLevel(e.target.value)} style={{ width: 'auto' }}>
          <option value="">{t('adm.all')}</option>
          {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
          <option value="none">{t('adm.wNoLevel')}</option>
        </select>
        <button type="button" className="btn btn-primary" data-word-add onClick={() => setEditing('new')} style={{ marginLeft: 'auto' }}><i className="ph ph-plus" />{t('adm.wAdd')}</button>
      </div>
      {total === null ? <p className="card-meta">{t('common.loading')}</p> : <div className="card-meta">{t('adm.wTotal', { n: total })}</div>}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ textAlign: 'left', color: 'var(--color-neutral-400)' }}>
              {(['adm.wWord', 'adm.wPos', 'adm.cLevel', 'adm.wMeaningVi', 'adm.wLearners'] as Key[]).map((k) => <th key={k} style={{ padding: '6px 8px', fontWeight: 500 }}>{t(k)}</th>)}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((w) => (
              <tr key={w.id} data-word-row={w.word} style={{ borderTop: '1px solid var(--color-divider)' }}>
                <td style={{ padding: '8px' }}>{w.word}{w.builtin && <span className="tag tag-accent" style={{ marginLeft: 6 }}>{t('adm.sBuiltin')}</span>}</td>
                <td style={{ padding: '8px' }}>{w.pos || '—'}</td>
                <td style={{ padding: '8px' }}>{w.level || '—'}</td>
                <td style={{ padding: '8px', maxWidth: 360 }}>{w.definition_vi || <span className="card-meta">{w.definition}</span>}</td>
                <td style={{ padding: '8px' }}>{w.learners}</td>
                <td style={{ padding: '8px', textAlign: 'right' }}><button type="button" className="btn btn-secondary" data-word-edit onClick={() => setEditing(w)}>{t('adm.edit')}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {total !== null && rows.length < total && <button type="button" className="btn btn-secondary" onClick={() => load(rows.length)} style={{ alignSelf: 'flex-start' }}>{t('adm.more')}</button>}
      {editing && <Editor backend={backend} word={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
        onSaved={(w, added) => (added ? (setQuery(w.word), setQ(w.word), setLevel(''), void load(0)) : setRows((r) => r.map((x) => (x.id === w.id ? w : x))), setEditing(null))}
        onDeleted={(id) => (setRows((r) => r.filter((x) => x.id !== id)), setTotal((n) => (n === null ? n : n - 1)), setEditing(null))} />}
    </div>
  )
}

function Editor({ backend, word, onClose, onSaved, onDeleted }: { backend: Backend; word: AdminWord | null; onClose: () => void; onSaved: (w: AdminWord, added: boolean) => void; onDeleted: (id: number) => void }) {
  const { t } = useI18n()
  const [f, setF] = useState<AdminWordInput>({
    word: word?.word ?? '', pos: word?.pos ?? 'noun', level: word?.level ?? 'A1', phonetic: word?.phonetic ?? '',
    definition: word?.definition ?? '', definition_vi: word?.definition_vi ?? '', example: word?.example ?? '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Key | null>(null)
  const [sure, setSure] = useState(false) // deleting takes a second press
  const ok = f.word.trim() !== '' && (f.definition.trim() !== '' || f.definition_vi.trim() !== '')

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
    void run(async () => onSaved(await (word ? backend.adminEditWord(word.id, f) : backend.adminAddWord(f)), !word))
  }

  const field = (name: 'word' | 'phonetic' | 'definition' | 'definition_vi' | 'example', label: Key, max: number, rows = 1, locked = false) => (
    <div className="field">
      <label htmlFor={`w-${name}`}>{t(label)}</label>
      {rows > 1
        ? <textarea id={`w-${name}`} data-field={name} className="input" rows={rows} maxLength={max} value={f[name]} onChange={(e) => setF({ ...f, [name]: e.target.value })} />
        : <input id={`w-${name}`} data-field={name} className="input" maxLength={max} disabled={locked} value={f[name]} onChange={(e) => setF({ ...f, [name]: e.target.value })} />}
    </div>
  )

  return (
    <Modal title={t(word ? 'adm.wEditTitle' : 'adm.wAdd')} onClose={onClose} width={560}>
      <form data-word-editor onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {word?.builtin && <div className="card-meta">{t('adm.wBuiltinLocked')}</div>}
        {field('word', 'adm.wWord', 80, 1, word?.builtin)}
        <div style={{ display: 'flex', gap: 12 }}>
          <div className="field">
            <label htmlFor="w-pos">{t('adm.wPos')}</label>
            <select id="w-pos" data-field="pos" className="input" disabled={word?.builtin} value={f.pos} onChange={(e) => setF({ ...f, pos: e.target.value })}>
              <option value="">—</option>
              {f.pos && !POS.includes(f.pos) && <option value={f.pos}>{f.pos}</option>}
              {POS.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="w-level">{t('adm.cLevel')}</label>
            <select id="w-level" data-field="level" className="input" value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })}>
              <option value="">{t('adm.wNoLevel')}</option>
              {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </div>
        </div>
        {field('phonetic', 'adm.wPhonetic', 80)}
        {field('definition', 'adm.wMeaningEn', 1000, 2)}
        {field('definition_vi', 'adm.wMeaningVi', 1000, 2)}
        <div className="card-meta">{t('adm.wViHint')}</div>
        {field('example', 'adm.wExample', 500, 2)}
        {error && <div role="alert" style={{ fontSize: 13, color: 'var(--color-danger)' }}>{t(error)}</div>}
        <button type="submit" className="btn btn-primary" data-word-save disabled={busy || !ok} style={{ alignSelf: 'flex-start' }}>{t('adm.save')}</button>
        {word && (word.builtin || word.learners > 0
          ? <div className="card-meta">{t(word.builtin ? 'adm.wBuiltinLocked' : 'adm.wUsedNoDelete')}</div>
          : <button type="button" className="btn btn-ghost" data-word-delete disabled={busy} style={{ alignSelf: 'flex-start', color: 'var(--color-danger)' }} onClick={() => (sure ? void run(async () => (await backend.adminDeleteWord(word.id), onDeleted(word.id))) : setSure(true))}><i className="ph ph-trash" />{t(sure ? 'adm.sDeleteSure' : 'adm.sDelete')}</button>)}
      </form>
    </Modal>
  )
}

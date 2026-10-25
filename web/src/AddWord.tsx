import { useRef, useState, type FormEvent } from 'react'
import type { Backend } from './backend'
import { useI18n, type Key } from './i18n'
import { WORD_MAX, apiErrorCode, checkWord, normalizeWord } from './wordForm'

const API_ERRORS: Record<string, Key> = { word_invalid: 'vocab.errLetters', already_in_list: 'vocab.errDup', too_many_words: 'vocab.errLimit' }
const PROBLEMS: Record<string, Key> = { empty: 'vocab.errEmpty', long: 'vocab.errLong', letters: 'vocab.errLetters' }

type Note = { kind: 'ok' | 'error'; text: string }

/** A small form for a word of the learner's own: the word, and optionally its meaning and an example. */
export default function AddWord({ backend, onAdded, onClose }: { backend: Backend; onAdded: () => void; onClose: () => void }) {
  const { t } = useI18n()
  const [word, setWord] = useState('')
  const [meaning, setMeaning] = useState('')
  const [example, setExample] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<Note | null>(null)
  const wordInput = useRef<HTMLInputElement>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const problem = checkWord(word)
    if (problem) return setNote({ kind: 'error', text: t(PROBLEMS[problem]) })
    setBusy(true)
    try {
      const r = await backend.createWord({ word, definition: meaning, example })
      setNote({ kind: 'ok', text: t(r.existing ? 'vocab.addedShared' : 'vocab.added', { word: r.word.word }) })
      setWord('')
      setMeaning('')
      setExample('')
      onAdded()
      wordInput.current?.focus()
    } catch (err) {
      const key = API_ERRORS[apiErrorCode(err) ?? ''] ?? 'vocab.errGeneric'
      setNote({ kind: 'error', text: t(key) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="card elev-sm" data-add-word onSubmit={submit} style={{ padding: 18, gap: 12 }} noValidate>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
        <div>
          <div style={{ fontSize: 15, fontWeight: 500 }}>{t('vocab.addTitle')}</div>
          <div style={{ fontSize: 12, color: 'var(--color-neutral-400)' }}>{t('vocab.addSub')}</div>
        </div>
        <button type="button" className="btn btn-ghost" onClick={onClose}>{t('vocab.addClose')}</button>
      </div>
      <div className="field">
        <label htmlFor="aw-word">{t('vocab.fWord')}</label>
        <input id="aw-word" ref={wordInput} className="input" value={word} maxLength={WORD_MAX} autoComplete="off" autoCapitalize="none" spellCheck={false} autoFocus onChange={(e) => (setWord(e.target.value), setNote(null))} />
      </div>
      <div className="field">
        <label htmlFor="aw-meaning">{t('vocab.fMeaning')}</label>
        <input id="aw-meaning" className="input" value={meaning} maxLength={300} onChange={(e) => setMeaning(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="aw-example">{t('vocab.fExample')}</label>
        <input id="aw-example" className="input" value={example} maxLength={300} onChange={(e) => setExample(e.target.value)} />
      </div>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="submit" className="btn btn-primary" disabled={busy || !normalizeWord(word)}><i className="ph ph-plus" />{t('vocab.addBtn')}</button>
        {note && (
          <div role={note.kind === 'error' ? 'alert' : 'status'} data-note={note.kind} style={{ fontSize: 13, color: note.kind === 'error' ? 'var(--color-danger)' : 'var(--color-accent-300)' }}>{note.text}</div>
        )}
      </div>
    </form>
  )
}

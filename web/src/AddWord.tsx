import { useRef, useState, type FormEvent } from 'react'
import type { Backend } from './backend'
import { useI18n, type Key } from './i18n'
import { LEVELS, type Level } from './types'
import { POS_LIST, WORD_MAX, apiErrorCode, checkWord, normalizeWord } from './wordForm'

const API_ERRORS: Record<string, Key> = { word_invalid: 'vocab.errLetters', pos_invalid: 'vocab.errPos', level_invalid: 'vocab.errGeneric', already_in_list: 'vocab.errDup', too_many_words: 'vocab.errLimit' }
const PROBLEMS: Record<string, Key> = { empty: 'vocab.errEmpty', long: 'vocab.errLong', letters: 'vocab.errLetters' }

type Note = { kind: 'ok' | 'error'; text: string }

/** One word of the learner's own: the word, its part of speech and level, and optionally a meaning and an example. */
export default function AddWord({ backend, defaultLevel, onAdded }: { backend: Backend; defaultLevel: Level; onAdded: () => void }) {
  const { t } = useI18n()
  const [word, setWord] = useState('')
  const [pos, setPos] = useState('')
  const [level, setLevel] = useState<Level | ''>('') // empty until the learner picks one: then it is the learner's own level
  const [meaning, setMeaning] = useState('')
  const [example, setExample] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<Note | null>(null)
  const wordInput = useRef<HTMLInputElement>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const problem = checkWord(word)
    if (problem) return setNote({ kind: 'error', text: t(PROBLEMS[problem]) })
    if (!pos) return setNote({ kind: 'error', text: t('vocab.errPos') })
    setBusy(true)
    try {
      const r = await backend.createWord({ word, pos, level: level || defaultLevel, definition: meaning, example })
      setNote({ kind: 'ok', text: t(r.existing ? 'vocab.addedShared' : 'vocab.added', { word: r.word.word }) })
      setWord('')
      setMeaning('')
      setExample('')
      onAdded()
      wordInput.current?.focus() // the part of speech and level stay, since a batch of words is often alike
    } catch (err) {
      setNote({ kind: 'error', text: t(API_ERRORS[apiErrorCode(err) ?? ''] ?? 'vocab.errGeneric') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form data-add-word onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }} noValidate>
      <div className="field">
        <label htmlFor="aw-word">{t('vocab.fWord')}</label>
        <input id="aw-word" ref={wordInput} className="input" value={word} maxLength={WORD_MAX} autoComplete="off" autoCapitalize="none" spellCheck={false} autoFocus onChange={(e) => (setWord(e.target.value), setNote(null))} />
      </div>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <div className="field" style={{ flex: '1 1 160px' }}>
          <label htmlFor="aw-pos">{t('vocab.fPos')}</label>
          <select id="aw-pos" className="input" value={pos} onChange={(e) => (setPos(e.target.value), setNote(null))}>
            <option value="">{t('vocab.posPick')}</option>
            {POS_LIST.map((p) => <option key={p} value={p}>{t(`pos.${p}` as Key)}</option>)}
          </select>
        </div>
        <div className="field" style={{ flex: '1 1 120px' }}>
          <label htmlFor="aw-level">{t('vocab.fLevel')}</label>
          <select id="aw-level" className="input" value={level || defaultLevel} onChange={(e) => setLevel(e.target.value as Level)}>
            {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        </div>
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
        {note && <div role={note.kind === 'error' ? 'alert' : 'status'} data-note={note.kind} style={{ fontSize: 13, color: note.kind === 'error' ? 'var(--color-danger)' : 'var(--color-accent-300)' }}>{note.text}</div>}
      </div>
    </form>
  )
}

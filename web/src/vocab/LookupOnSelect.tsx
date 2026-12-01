import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import AddMeaning from './AddMeaning'
import WordDetail from './WordDetail'
import { addProblem } from './addProblem'
import type { AddChoice } from './addChoice'
import type { Backend } from '../backend'
import { groupByWord, type WordGroup } from './dictionary'
import { useI18n, type Key } from '../i18n'
import Modal from '../ui/Modal'
import { baseForms, cleanSelection, wordsOf } from './selection'
import type { DictionaryWord } from '../types'
import { apiErrorCode } from './wordForm'

type Found = { shown: string; groups: WordGroup[] } | 'none' | 'failed'

/** Find what the dictionary has for a selection: the phrase or word itself, else (for one word) its base forms. */
async function find(backend: Backend, text: string): Promise<Found> {
  const tries = text.includes(' ') ? [text.toLowerCase()] : baseForms(text)
  for (const q of tries) {
    const page = await backend.searchDictionary(q, 40, 0, true)
    const items = page.items.filter((w) => w.word === q)
    if (items.length) return { shown: q, groups: groupByWord(items) }
  }
  return 'none'
}

/** The pop-up that shows what the app dictionary has for the selected text, with the same add box as the dictionary (meanings to keep,
 *  own wording, level, picture). A word that is not there can be added as the learner's own. */
function WordLookup({ backend, text, onText, onAddOwn, onClose }: { backend: Backend; text: string; onText: (t: string) => void; onAddOwn: (word: string) => void; onClose: () => void }) {
  const { t } = useI18n()
  const [answer, setAnswer] = useState<{ key: string; found: Found } | null>(null)
  const [again, setAgain] = useState(0)
  const [dialog, setDialog] = useState<{ entry: DictionaryWord; only?: number; english?: boolean } | null>(null) // the add box: the word, and the meaning that was tapped
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState<Key | null>(null)

  const key = `${again}|${text}`
  const found = answer?.key === key ? answer.found : null // null: still looking (for this text)
  useEffect(() => {
    let alive = true
    find(backend, text).then((r) => alive && setAnswer({ key, found: r }), () => alive && setAnswer({ key, found: 'failed' }))
    return () => { alive = false }
  }, [backend, text, key])

  async function save(choice: AddChoice) {
    if (!dialog) return
    setBusy(true)
    setSaveError(null)
    try {
      await backend.addDictionaryWord(dialog.entry.id, choice)
      setDialog(null)
      setAgain((n) => n + 1)
    } catch (err) {
      setSaveError(addProblem(apiErrorCode(err)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={text} onClose={onClose} width={520}>
      <div data-lookup style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {found === null && <div role="status" className="card-meta">{t('sel.searching')}</div>}
        {found === 'failed' && <div role="alert" style={{ color: 'var(--color-danger)', fontSize: 13 }}>{t('vocab.errGeneric')}</div>}
        {found === 'none' && (
          <div data-lookup-none style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <span>{t('sel.none', { q: text })}</span>
            {text.includes(' ') && (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <span className="card-meta">{t('sel.tryWord')}</span>
                {wordsOf(text).map((w) => <button key={w} type="button" className="btn btn-secondary" data-lookup-word={w} onClick={() => onText(w)} style={{ padding: '4px 12px' }}>{w}</button>)}
              </div>
            )}
            <div><button type="button" className="btn btn-secondary" data-lookup-add-own onClick={() => (onClose(), onAddOwn(text.toLowerCase()))}><i className="ph ph-plus" />{t('dict.addOwn', { q: text.toLowerCase() })}</button></div>
          </div>
        )}
        {found && found !== 'none' && found !== 'failed' && (
          <>
            {found.shown !== text.toLowerCase() && <div data-lookup-base className="card-meta">{t('sel.showing', { base: found.shown, q: text })}</div>}
            {found.groups.map((g) => (
              <div key={g.word} data-lookup-word-card={g.word}>
                <WordDetail group={g} busyId={busy && dialog ? dialog.entry.id : null} onPick={(w, which, kept) => (setSaveError(null), setDialog(which === 'en' ? { entry: w, english: true } : { entry: w, only: kept ? undefined : which }))} />
              </div>
            ))}
          </>
        )}
      </div>
      {dialog && <AddMeaning key={`${dialog.entry.id}-${dialog.english ? 'en' : dialog.only ?? 'all'}`} backend={backend} entry={dialog.entry} only={dialog.only} english={dialog.english} busy={busy} error={saveError} onSave={save} onClose={() => setDialog(null)} />}
    </Modal>
  )
}

type Sel = { text: string; x: number; y: number }

/** Wraps a text: when the learner selects a word or a short phrase in it, a small button appears by the selection; it opens the
 *  dictionary for that text so they can look it up or add it to their words. */
export default function LookupOnSelect({ backend, onAddOwn, children, style }: { backend: Backend; onAddOwn: (word: string) => void; children: ReactNode; style?: CSSProperties }) {
  const { t } = useI18n()
  const box = useRef<HTMLDivElement>(null)
  const [sel, setSel] = useState<Sel | null>(null)
  const [text, setText] = useState<string | null>(null)

  const read = useCallback(() => {
    const s = window.getSelection()
    const node = box.current
    if (!s || !node || s.rangeCount === 0 || s.isCollapsed) return setSel(null)
    const range = s.getRangeAt(0)
    const clean = node.contains(range.commonAncestorContainer) ? cleanSelection(s.toString()) : null
    if (!clean) return setSel(null)
    const r = range.getBoundingClientRect()
    const below = r.bottom + 46 < window.innerHeight
    setSel({ text: clean, x: Math.min(Math.max(r.left + r.width / 2, 90), window.innerWidth - 90), y: below ? r.bottom + 8 : Math.max(8, r.top - 46) })
  }, [])

  useEffect(() => {
    const later = () => window.setTimeout(read, 0) // after the browser has settled the selection
    const node = box.current
    node?.addEventListener('mouseup', later)
    node?.addEventListener('touchend', later)
    node?.addEventListener('keyup', later)
    const gone = () => { if (window.getSelection()?.isCollapsed) setSel(null) }
    const hide = () => setSel(null)
    document.addEventListener('selectionchange', gone)
    window.addEventListener('scroll', hide, true)
    return () => {
      node?.removeEventListener('mouseup', later)
      node?.removeEventListener('touchend', later)
      node?.removeEventListener('keyup', later)
      document.removeEventListener('selectionchange', gone)
      window.removeEventListener('scroll', hide, true)
    }
  }, [read])

  return (
    <div ref={box} data-lookup-area style={style}>
      {children}
      {sel && (
        <button type="button" className="btn btn-primary" data-lookup-pop onMouseDown={(e) => e.preventDefault()} onClick={() => (setText(sel.text), setSel(null), window.getSelection()?.removeAllRanges())} style={{ position: 'fixed', left: sel.x, top: sel.y, transform: 'translateX(-50%)', zIndex: 60, padding: '8px 14px', maxWidth: 'calc(100vw - 24px)', boxShadow: 'var(--shadow-md, 0 6px 18px rgba(0,0,0,.2))' }}>
          <i className="ph ph-magnifying-glass" />{t('sel.lookup', { q: sel.text })}
        </button>
      )}
      {text && <WordLookup backend={backend} text={text} onText={setText} onAddOwn={onAddOwn} onClose={() => setText(null)} />}
    </div>
  )
}

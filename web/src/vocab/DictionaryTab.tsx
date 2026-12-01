import { useEffect, useRef, useState } from 'react'
import type { Backend } from '../backend'
import { addProblem } from './addProblem'
import AddMeaning from './AddMeaning'
import WordDetail from './WordDetail'
import AddWord from './AddWord'
import Modal from '../ui/Modal'
import { useLoad } from '../ui/hooks'
import type { AddChoice } from './addChoice'
import { groupByWord, isVietnamese, nextIndex, senses, splitMatch } from './dictionary'
import { useI18n, type Key } from '../i18n'
import type { DictionaryWord, Level, VocabWord } from '../types'
import { apiErrorCode } from './wordForm'
import { useDictionarySearch } from './useDictionary'

const PAGE = 20
const ROW = 58 // height of one suggestion row: the list shows three

/** The app dictionary: search the shared word list and add words from it to your own list. */
/** A word the dictionary lacks, added in a window over the lookup (no trip to another page): the same form as "add your own words". */
function AddOwnDialog({ backend, word, onDone, onClose }: { backend: Backend; word: string; onDone: () => void; onClose: () => void }) {
  const { t } = useI18n()
  const me = useLoad(() => backend.me())
  const flags = useLoad(() => backend.vocab())
  return (
    <Modal title={t('vocab.addTitle')} onClose={onClose} width={560}>
      <AddWord backend={backend} defaultLevel={(me.data?.level ?? 'B1') as Level} imagesEnabled={!!flags.data?.images_enabled} pictureSearch={!!flags.data?.picture_search} initialWord={word} buddy={me.data?.settings.mascot} onAdded={onDone} />
    </Modal>
  )
}

export default function Dictionary({ backend, onAdded }: { backend: Backend; onAdded: (w: VocabWord) => void; onAddOwn?: (word: string) => void }) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [busyId, setBusyId] = useState<number | null>(null)
  const [note, setNote] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const dict = useDictionarySearch(backend, query, { limit: PAGE, byWord: true })
  // Two steps: typing shows a short list of words to choose from; choosing one (tap, or Enter) opens its full meanings.
  const [picked, setPicked] = useState<string | null>(null)
  const [active, setActive] = useState(-1)
  const groups = groupByWord(dict.items)
  const shown = picked ? groups.filter((g) => g.word.toLowerCase() === picked.toLowerCase()) : []
  const choosing = !picked && dict.query !== '' && groups.length > 0
  // the dictionary may lack the word typed (it is not in the list): a last choice adds it as the learner's own, like Enter does when nothing is found
  const canAdd = choosing && !isVietnamese(dict.query) && !groups.some((g) => g.word.toLowerCase() === dict.query)
  const rows = groups.length + (canAdd ? 1 : 0) // the words, then that choice

  function pick(word: string) {
    setPicked(word)
    setQuery(word)
    setActive(-1)
  }
  const current = useRef('') // what is typed now, to drop an answer that comes back for older text
  useEffect(() => { current.current = dict.query }, [dict.query])
  function onKeyDown(ev: React.KeyboardEvent<HTMLInputElement>) {
    if (picked) return
    const q = dict.query
    const settled = !dict.loading && !dict.failed // the list on screen is the answer for what is typed
    if (ev.key === 'Enter' && q && !(settled && groups.length)) {
      // The list is not in yet (the search waits a moment after the last key) or it is empty: ask now instead of waiting, then open the word
      // if the dictionary has it, or the add box if it does not.
      ev.preventDefault()
      if (settled && dict.total === 0) return isVietnamese(q) ? undefined : setOwn(q)
      void backend.searchDictionary(q, PAGE, 0, true).then((page) => {
        if (current.current !== q) return
        if (page.total === 0) { if (!isVietnamese(q)) setOwn(q) } else if (page.items[0]) pick(page.items[0].word)
      }, () => undefined)
      return
    }
    if (!groups.length) return
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault()
      setActive((i) => nextIndex(i, rows, ev.key as 'ArrowDown' | 'ArrowUp'))
    } else if (ev.key === 'Enter') {
      ev.preventDefault()
      if (canAdd && active === groups.length) setOwn(q)
      else pick(groups[active >= 0 ? active : 0].word)
    }
  }

  const [own, setOwn] = useState<string | null>(null) // a word the dictionary lacks, being added in a window
  const [dialog, setDialog] = useState<{ entry: DictionaryWord; only?: number; english?: boolean } | null>(null) // the add box: the word, and the meaning that was tapped
  const [saveError, setSaveError] = useState<Key | null>(null)

  /** Tapping a meaning opens the add box with it chosen; this saves what the learner kept there. */
  async function save(choice: AddChoice) {
    if (!dialog) return
    const w = dialog.entry
    setBusyId(w.id)
    setSaveError(null)
    setNote(null)
    try {
      const r = await backend.addDictionaryWord(w.id, choice)
      dict.patch(w.id, { in_my_list: true, my_senses: r.mine?.senses ?? null, my_definition: r.mine?.definition ?? null, my_example: r.mine?.example ?? null, my_pos: r.mine?.pos ?? null, my_level: r.mine?.level ?? null, my_image: r.mine?.image ?? null, ...(r.mine?.image ? { image: r.mine.image } : {}) })
      setNote({ kind: 'ok', text: t(w.in_my_list ? 'dict.updated' : 'dict.added', { word: w.word }) })
      onAdded(r.word)
      setDialog(null)
    } catch (err) {
      setSaveError(addProblem(apiErrorCode(err)))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div data-dictionary style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <input data-dict-search className="input" type="search" autoComplete="off" autoCapitalize="none" spellCheck={false} aria-label={t('dict.search')} placeholder={t('dict.search')} value={query} onChange={(e) => (setQuery(e.target.value), setPicked(null), setActive(-1), setNote(null))} onKeyDown={onKeyDown} style={{ maxWidth: 360 }} />
      {note && <div role={note.kind === 'error' ? 'alert' : 'status'} data-dict-note={note.kind} style={{ fontSize: 13, color: note.kind === 'error' ? 'var(--color-danger)' : 'var(--color-accent-300)' }}>{note.text}</div>}
      {dict.query && !dict.loading && dict.failed && <div role="alert" style={{ fontSize: 13, color: 'var(--color-danger)' }}>{t('vocab.errGeneric')}</div>}
      {dict.query && !dict.loading && !dict.failed && dict.total === 0 && (
        <div data-dict-none style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ color: 'var(--color-neutral-400)' }}>{t('dict.none', { q: dict.query })}</span>
          {!isVietnamese(dict.query) && <button className="btn btn-secondary" data-dict-add-own onClick={() => setOwn(dict.query)}><i className="ph ph-plus" />{t('dict.addOwn', { q: dict.query })}</button>}
        </div>
      )}
      {choosing && (
        <ul role="listbox" aria-label={t('dict.search')} data-dict-suggest onScroll={(ev) => { const el = ev.currentTarget; if (dict.canLoadMore && el.scrollTop + el.clientHeight >= el.scrollHeight - 40) void dict.more() }} style={{ listStyle: 'none', margin: 0, padding: 0, maxHeight: ROW * 3, overflowY: 'auto', border: '1px solid var(--color-divider)', borderRadius: 14, background: 'var(--color-surface, transparent)' }}>
          {groups.map((g, i) => {
            const [typed, rest] = dict.matched === 'meaning' ? ['', g.word] : splitMatch(g.word, dict.query)
            const short = g.entries.find((x) => x.definition)?.definition ?? senses(g.entries[0]?.definition_vi)[0] ?? ''
            return (
              <li key={g.word} role="option" aria-selected={i === active} data-dict-suggest-word={g.word}>
                <button type="button" onClick={() => pick(g.word)} onMouseEnter={() => setActive(i)} style={{ display: 'block', width: '100%', height: ROW, textAlign: 'left', padding: '10px 16px', border: 0, borderBottom: i < groups.length - 1 ? '1px solid var(--color-divider)' : 0, background: i === active ? 'rgba(127,127,127,.12)' : 'transparent', color: 'inherit', font: 'inherit', cursor: 'pointer' }}>
                  <div style={{ fontSize: 16, lineHeight: 1.3 }}><b style={{ fontWeight: 600 }}>{typed}</b>{rest}</div>
                  {short && <div style={{ fontSize: 12.5, lineHeight: 1.3, color: 'var(--color-neutral-400)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{short}</div>}
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {canAdd && (
        <button type="button" className="btn btn-secondary" data-dict-add-own-row onClick={() => setOwn(dict.query)} onMouseEnter={() => setActive(groups.length)} style={{ justifyContent: 'flex-start', padding: '10px 16px', ...(active === groups.length ? { outline: '2px solid var(--color-accent)' } : {}) }}>
          <i className="ph ph-plus" />{t('dict.addOwn', { q: dict.query })}
        </button>
      )}
      {shown.length > 0 && (
        <div className="card elev-sm" style={{ padding: '4px 16px', gap: 0 }}>
          {shown.map((g) => (
            <div key={g.word} style={{ borderBottom: '1px solid var(--color-divider)' }}>
              <WordDetail group={g} busyId={busyId} matchedQuery={dict.matched === 'meaning' ? dict.query : ''} onPick={(w, which, kept) => (setSaveError(null), setDialog(which === 'en' ? { entry: w, english: true } : { entry: w, only: kept ? undefined : which }))} />
            </div>
          ))}
        </div>
      )}
      {dialog && <AddMeaning key={`${dialog.entry.id}-${dialog.english ? 'en' : dialog.only ?? 'all'}`} backend={backend} entry={dialog.entry} only={dialog.only} english={dialog.english} busy={busyId === dialog.entry.id} error={saveError} onSave={save} onClose={() => setDialog(null)} />}
      {own !== null && <AddOwnDialog backend={backend} word={own} onClose={() => setOwn(null)} onDone={() => (setOwn(null), setNote({ kind: 'ok', text: t('dict.added', { word: own }) }))} />}
    </div>
  )
}

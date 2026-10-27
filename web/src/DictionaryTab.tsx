import { useEffect, useState } from 'react'
import type { Backend } from './backend'
import AddMeaning, { addProblem } from './AddMeaning'
import type { AddChoice } from './addChoice'
import { groupByWord, highlight, isVietnamese, senses, splitMatch } from './dictionary'
import { useI18n, type Key } from './i18n'
import type { DictionaryWord, VocabWord } from './types'
import PronounceButtons from './PronounceButtons'
import { POS_LIST, apiErrorCode } from './wordForm'
import { useDictionarySearch } from './useDictionary'
import { levelText, levelTitle } from './levelText'

const PAGE = 20

/** The app dictionary: search the shared word list and add words from it to your own list. */
export default function Dictionary({ backend, onAdded, onAddOwn }: { backend: Backend; onAdded: (w: VocabWord) => void; onAddOwn: (word: string) => void }) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [busyId, setBusyId] = useState<number | null>(null)
  const [note, setNote] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const dict = useDictionarySearch(backend, query, { limit: PAGE, byWord: true })
  // the size of the dictionary, asked once with no search text
  const [size, setSize] = useState<number | null>(null)
  useEffect(() => {
    backend.searchDictionary('', 1, 0, true).then((p) => setSize(p.total), () => undefined)
  }, [backend])

  const [dialog, setDialog] = useState<{ entry: DictionaryWord; only?: number } | null>(null) // the add box: the word, and the meaning whose + was pressed
  const [saveError, setSaveError] = useState<Key | null>(null)

  /** Save what the learner chose in the add box: the meanings kept and their wording of the definition and the example. */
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
  const pos = (p: string) => ((POS_LIST as readonly string[]).includes(p) ? t(`pos.${p}` as Key) : p)

  return (
    <div data-dictionary style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ fontSize: 13, color: 'var(--color-neutral-400)' }}>{t('dict.intro', { n: size ?? 0 })}</div>
      <input data-dict-search className="input" type="search" autoComplete="off" autoCapitalize="none" spellCheck={false} aria-label={t('dict.search')} placeholder={t('dict.search')} value={query} onChange={(e) => (setQuery(e.target.value), setNote(null))} style={{ maxWidth: 360 }} />
      {note && <div role={note.kind === 'error' ? 'alert' : 'status'} data-dict-note={note.kind} style={{ fontSize: 13, color: note.kind === 'error' ? 'var(--color-danger)' : 'var(--color-accent-300)' }}>{note.text}</div>}
      {dict.query && !dict.loading && dict.failed && <div role="alert" style={{ fontSize: 13, color: 'var(--color-danger)' }}>{t('vocab.errGeneric')}</div>}
      {dict.query && !dict.loading && !dict.failed && dict.total > 0 && <div data-dict-count data-matched={dict.matched} style={{ fontSize: 12, color: 'var(--color-neutral-400)' }}>{t(dict.matched === 'meaning' ? 'dict.matchesMeaning' : 'dict.matches', { n: dict.total, q: dict.query })}</div>}
      {dict.query && !dict.loading && !dict.failed && dict.total === 0 && (
        <div data-dict-none style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ color: 'var(--color-neutral-400)' }}>{t('dict.none', { q: dict.query })}</span>
          {!isVietnamese(dict.query) && <button className="btn btn-secondary" data-dict-add-own onClick={() => onAddOwn(dict.query)}><i className="ph ph-plus" />{t('dict.addOwn', { q: dict.query })}</button>}
        </div>
      )}
      {dict.items.length > 0 && (
        <div className="card elev-sm" style={{ padding: '4px 16px', gap: 0 }}>
          {groupByWord(dict.items).map((g) => {
            const [typed, rest] = dict.matched === 'meaning' ? ['', g.word] : splitMatch(g.word, dict.query)
            return (
              <div key={g.word} data-dict-word={g.word} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', padding: '14px 0', borderBottom: '1px solid var(--color-divider)' }}>
                {g.image && <img src={g.image} alt="" loading="lazy" referrerPolicy="no-referrer" width={56} height={56} style={{ width: 56, height: 56, objectFit: 'contain', background: '#fff', padding: 3, borderRadius: 12, flexShrink: 0 }} />}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 20 }}><b data-typed style={{ fontWeight: 600 }}>{typed}</b>{rest}</span>
                    {g.phonetic && <span data-dict-ipa style={{ fontSize: 13, color: 'var(--color-neutral-400)' }}>{g.phonetic}</span>}
                    <PronounceButtons word={g.word} />
                  </div>
                  {g.entries.map((w) => {
                    const list = senses(w.definition_vi)
                    return (
                      <div key={w.id} data-dict-row={`${w.word}|${w.pos}`} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-start', justifyContent: 'space-between' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, flex: '1 1 160px' }}>
                          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                            {w.pos && <span data-dict-pos style={{ fontSize: 12, fontWeight: 600, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--color-neutral-400)' }}>{pos(w.pos)}</span>}
                            {w.level && <span className="tag tag-neutral" title={levelTitle(w, t('level.estimated'), t('level.estimatedAi'))}>{levelText(w)}</span>}
                          </div>
                          {list.length > 0 && (
                            <ul data-dict-vi style={{ margin: 0, paddingLeft: 18, fontSize: 14, fontWeight: 500, lineHeight: 1.5 }}>
                              {list.map((m, i) => {
                                const kept = w.in_my_list && (w.my_senses == null || w.my_senses.includes(i))
                                return (
                                  <li key={i} data-dict-sense={i} data-kept={kept} style={{ overflowWrap: 'anywhere' }}>
                                    {dict.matched === 'meaning' ? highlight(m, dict.query).map((x, j) => (x.hit ? <mark key={j} data-dict-hit style={{ background: 'color-mix(in srgb, var(--color-accent) 28%, transparent)', color: 'inherit', borderRadius: 4 }}>{x.text}</mark> : x.text)) : m}
                                    <button type="button" className="btn btn-ghost" data-dict-add-sense={i} aria-label={t(kept ? 'addm.edit' : 'addm.addMeaning')} title={t(kept ? 'addm.edit' : 'addm.addMeaning')} onClick={() => (setSaveError(null), setDialog({ entry: w, only: kept ? undefined : i }))} style={{ padding: '0 6px', marginLeft: 6, minHeight: 24, color: kept ? 'var(--color-accent)' : undefined }}><i className={`ph ${kept ? 'ph-check-circle' : 'ph-plus-circle'}`} /></button>
                                  </li>
                                )
                              })}
                            </ul>
                          )}
                          {w.definition && <div data-dict-en style={list.length ? { fontSize: 12, color: 'var(--color-neutral-400)', overflowWrap: 'anywhere' } : { fontSize: 13, overflowWrap: 'anywhere' }}>{w.definition}</div>}
                          {w.example && <div style={{ fontSize: 12, color: 'var(--color-accent-300)', overflowWrap: 'anywhere' }}>“{w.example}”</div>}
                        </div>
                        <div style={{ flexShrink: 0, marginLeft: 'auto' }}>
                          {w.in_my_list ? (
                            <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                              <span className="tag tag-neutral" data-dict-in-list><i className="ph ph-check" style={{ marginRight: 4 }} />{t('dict.inList')}</span>
                              <button className="btn btn-ghost" data-dict-edit disabled={busyId === w.id} onClick={() => (setSaveError(null), setDialog({ entry: w }))} style={{ padding: '4px 10px' }}><i className="ph ph-pencil-simple" />{t('addm.edit')}</button>
                            </span>
                          ) : (
                            <button className="btn btn-secondary" data-dict-add disabled={busyId === w.id} onClick={() => (setSaveError(null), setDialog({ entry: w }))}><i className="ph ph-plus" />{t('dict.add')}</button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      )}
      {dialog && <AddMeaning key={`${dialog.entry.id}-${dialog.only ?? 'all'}`} backend={backend} entry={dialog.entry} only={dialog.only} busy={busyId === dialog.entry.id} error={saveError} onSave={save} onClose={() => setDialog(null)} />}
      {dict.canLoadMore && <div><button className="btn btn-ghost" data-dict-more onClick={() => dict.more()}>{t('dict.more', { n: dict.total - dict.loaded })}</button></div>}
    </div>
  )
}

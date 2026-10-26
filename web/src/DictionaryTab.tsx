import { useEffect, useState } from 'react'
import type { Backend } from './backend'
import { splitMatch } from './dictionary'
import { useI18n, type Key } from './i18n'
import type { DictionaryWord, VocabWord } from './types'
import PronounceButtons from './PronounceButtons'
import { POS_LIST } from './wordForm'
import { useDictionarySearch } from './useDictionary'

const PAGE = 20

/** The app dictionary: search the shared word list and add words from it to your own list. */
export default function Dictionary({ backend, onAdded, onAddOwn }: { backend: Backend; onAdded: (w: VocabWord) => void; onAddOwn: (word: string) => void }) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [busyId, setBusyId] = useState<number | null>(null)
  const [note, setNote] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const dict = useDictionarySearch(backend, query, { limit: PAGE })
  // the size of the dictionary, asked once with no search text
  const [size, setSize] = useState<number | null>(null)
  useEffect(() => {
    backend.searchDictionary('', 1, 0).then((p) => setSize(p.total), () => undefined)
  }, [backend])

  async function add(w: DictionaryWord) {
    setBusyId(w.id)
    setNote(null)
    try {
      const r = await backend.addDictionaryWord(w.id)
      dict.markAdded(w.id)
      setNote({ kind: 'ok', text: t('dict.added', { word: w.word }) })
      onAdded(r.word)
    } catch {
      setNote({ kind: 'error', text: t('vocab.errGeneric') })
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
      {dict.query && !dict.loading && !dict.failed && dict.total > 0 && <div data-dict-count style={{ fontSize: 12, color: 'var(--color-neutral-400)' }}>{t('dict.matches', { n: dict.total, q: dict.query })}</div>}
      {dict.query && !dict.loading && !dict.failed && dict.total === 0 && (
        <div data-dict-none style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ color: 'var(--color-neutral-400)' }}>{t('dict.none', { q: dict.query })}</span>
          <button className="btn btn-secondary" data-dict-add-own onClick={() => onAddOwn(dict.query)}><i className="ph ph-plus" />{t('dict.addOwn', { q: dict.query })}</button>
        </div>
      )}
      {dict.items.length > 0 && (
        <div className="card elev-sm" style={{ padding: '4px 16px', gap: 0 }}>
          {dict.items.map((w) => {
            const [typed, rest] = splitMatch(w.word, dict.query)
            return (
              <div key={w.id} data-dict-row={`${w.word}|${w.pos}`} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-start', justifyContent: 'space-between', padding: '12px 0', borderBottom: '1px solid var(--color-divider)' }}>
                {w.image && <img src={w.image} alt="" loading="lazy" referrerPolicy="no-referrer" width={56} height={56} style={{ width: 56, height: 56, objectFit: 'contain', background: '#fff', padding: 3, borderRadius: 12, flexShrink: 0 }} />}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, flex: '1 1 160px' }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 16 }}><b data-typed style={{ fontWeight: 600 }}>{typed}</b>{rest}</span>
                    {w.pos && <span style={{ fontSize: 12, fontStyle: 'italic', color: 'var(--color-neutral-400)' }}>{pos(w.pos)}</span>}
                    {w.level && <span className="tag tag-neutral">{w.level}</span>}
                    <PronounceButtons word={w.word} />
                  </div>
                  {w.definition_vi && <div data-dict-vi style={{ fontSize: 14, fontWeight: 500, overflowWrap: 'anywhere' }}>{w.definition_vi}</div>}
                  {w.definition && <div data-dict-en style={w.definition_vi ? { fontSize: 12, color: 'var(--color-neutral-400)', overflowWrap: 'anywhere' } : { fontSize: 13, overflowWrap: 'anywhere' }}>{w.definition}</div>}
                  {w.example && <div style={{ fontSize: 12, color: 'var(--color-accent-300)', overflowWrap: 'anywhere' }}>“{w.example}”</div>}
                </div>
                <div style={{ flexShrink: 0, marginLeft: 'auto' }}>
                  {w.in_my_list ? (
                    <span className="tag tag-neutral" data-dict-in-list><i className="ph ph-check" style={{ marginRight: 4 }} />{t('dict.inList')}</span>
                  ) : (
                    <button className="btn btn-secondary" data-dict-add disabled={busyId === w.id} onClick={() => add(w)}><i className="ph ph-plus" />{t('dict.add')}</button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
      {dict.items.some((w) => w.definition_vi) && <div className="card-meta" data-dict-credit style={{ fontSize: 11 }}>{t('dict.credit')} <a href="https://github.com/skypediacode/english-vietnamese-dictionary" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a></div>}
      {dict.canLoadMore && <div><button className="btn btn-ghost" data-dict-more onClick={() => dict.more()}>{t('dict.more', { n: dict.total - dict.items.length })}</button></div>}
    </div>
  )
}

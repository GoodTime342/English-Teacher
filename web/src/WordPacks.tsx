import { useEffect, useState } from 'react'
import type { Backend } from './backend'
import { useLoad, Pending } from './hooks'
import { useI18n, type Key } from './i18n'
import Modal from './Modal'
import PronounceButtons from './PronounceButtons'
import { englishUnder, meaningOf } from './meaning'
import { groupPacks, lookOf } from './packGroups'
import type { PackCard, PackSummary, PackWord } from './types'
import { POS_LIST } from './wordForm'

const pct = (p: PackSummary) => (p.total ? Math.round(((p.added + p.known) / p.total) * 100) : 0)

/** Word sets: ready-made lists (TOEIC, business, everyday English, CEFR levels). Open one, and for each word either put it in your
 *  own list or say you already know it; the next word of the set comes up. */
export default function WordPacks({ backend, packId, onPack, onAdded }: { backend: Backend; packId: string | null; onPack: (id: string | null) => void; onAdded: () => void }) {
  const { t, lang } = useI18n()
  const list = useLoad(() => backend.packs())
  const [card, setCard] = useState<PackCard | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [overview, setOverview] = useState<PackWord[] | null>(null) // the whole package, when its pop-up is open
  const [preview, setPreview] = useState<{ pack: PackSummary; words: PackWord[] } | null>(null) // a package looked at before opening it
  const [undo, setUndo] = useState<{ pack: string; id: number; word: string } | null>(null)
  const title = (p: PackSummary) => (lang === 'vi' ? p.title_vi : p.title)
  const pos = (p: string) => ((POS_LIST as readonly string[]).includes(p) ? t(`pos.${p}` as Key) : p)

  async function run(fn: () => Promise<PackCard>, after?: () => void) {
    setBusy(true)
    setError(false)
    try {
      setCard(await fn())
      after?.()
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  // the set that is open is in the address (/vocabulary/sets/<id>): opening or closing one changes the address, and the address decides what shows
  const open = (id: string) => (setUndo(null), onPack(id))
  const close = () => (setUndo(null), onPack(null))
  const shown = card?.pack.id
  useEffect(() => {
    if (packId && shown !== packId) void run(() => backend.pack(packId))
    if (!packId && shown) (setCard(null), setUndo(null), list.reload())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [packId])
  const add = (c: PackCard) => run(() => backend.packAdd(c.pack.id, c.word!.id), () => (setUndo(null), onAdded()))
  const know = (c: PackCard) => run(() => backend.packKnown(c.pack.id, c.word!.id), () => setUndo({ pack: c.pack.id, id: c.word!.id, word: c.word!.word }))
  const back = () => undo && run(() => backend.packUnknown(undo.pack, undo.id), () => setUndo(null))

  if (!card) {
    if (!list.data) return <Pending error={list.error} reload={list.reload} />
    const families = groupPacks(list.data)
    return (
      <div data-packs style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
        <div style={{ fontSize: 13, color: 'var(--color-neutral-400)' }}>{t('pk.intro')}</div>
        {list.data.length === 0 && <div data-pack-none style={{ color: 'var(--color-neutral-400)' }}>{t('pk.none')}</div>}
        {error && <div role="alert" style={{ fontSize: 13, color: 'var(--color-danger)' }}>{t('vocab.errGeneric')}</div>}
        {families.map((f) => {
          const look = lookOf(f.family)
          return (
            <section key={f.family} data-pack-family={f.family} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap', paddingBottom: 6, borderBottom: `2px solid ${look.color}` }}>
                <h3 data-pack-family-title style={{ margin: 0, fontSize: 24 }}>{t(`pk.family.${f.family}` as Key)}</h3>
                <span className="card-meta">{t('pk.familyCount', { sets: f.sets.length, done: f.done, total: f.total })}</span>
              </div>
              {f.sets.map((g) => {
                const first = g.items[0]
                return (
                  <details key={g.set} data-pack-set={g.set} open={g.done > 0 || f.sets.length === 1} style={{ display: 'flex', flexDirection: 'column' }}>
                    <summary style={{ cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 3, padding: '4px 0 10px', listStyle: 'none' }}>
                      <span style={{ fontSize: 17, fontWeight: 600 }}><i className="ph ph-caret-right" style={{ marginRight: 6, fontSize: 14 }} />{title(first)}</span>
                      <span className="card-meta" style={{ lineHeight: 1.4 }}>{lang === 'vi' ? first.description_vi : first.description}</span>
                      <span className="card-meta" data-set-count>{t('pk.setCount', { done: g.done, total: g.total, n: g.items.length })}</span>
                    </summary>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingBottom: 8 }}>
                      {g.items.map((p) => (
                        <div key={p.id} className="card elev-sm" data-pack={p.id} style={{ padding: 12, gap: 12, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}>
                          <span aria-hidden style={{ width: 56, height: 56, borderRadius: 14, background: look.color, color: '#fff7ea', display: 'grid', placeItems: 'center', flex: 'none', position: 'relative' }}>
                            <i className={`ph ${look.icon}`} style={{ fontSize: 26 }} />
                            <b style={{ position: 'absolute', right: -6, bottom: -6, minWidth: 22, height: 22, borderRadius: 11, background: 'var(--color-surface)', color: 'var(--color-text)', fontSize: 12, display: 'grid', placeItems: 'center', boxShadow: 'var(--shadow-sm)' }}>{p.part}</b>
                          </span>
                          <div style={{ flex: '1 1 200px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
                            <div style={{ fontSize: 15, fontWeight: 500, lineHeight: 1.3 }}>{title(p)} · {t('pk.part', { k: p.part, n: p.parts })}</div>
                            <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }} className="card-meta">
                              <span data-pack-total><i className="ph ph-list-bullets" /> {t('pk.words', { n: p.total })}</span>
                              <span data-pack-count><i className="ph ph-check-circle" /> {t('pk.progress', { done: p.added + p.known, total: p.total })}</span>
                            </div>
                            <div style={{ height: 5, borderRadius: 3, background: 'var(--color-neutral-800)', overflow: 'hidden' }}>
                              <div data-pack-bar style={{ width: `${pct(p)}%`, height: '100%', background: look.color }} />
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <button className="btn btn-ghost" data-pack-preview disabled={busy} onClick={() => backend.packWords(p.id).then((w) => setPreview({ pack: p, words: w }), () => setError(true))}><i className="ph ph-eye" />{t('pk.preview')}</button>
                            <button className="btn btn-secondary" data-pack-open disabled={busy} onClick={() => open(p.id)}>
                              {p.left === 0 ? t('pk.review') : p.added + p.known > 0 ? t('pk.continue') : t('pk.start')}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </details>
                )
              })}
            </section>
          )
        })}
        {preview && <WordsModal pack={preview.pack} words={preview.words} title={`${title(preview.pack)} · ${t('pk.part', { k: preview.pack.part, n: preview.pack.parts })}`} onClose={() => setPreview(null)} />}
      </div>
    )
  }

  const p = card.pack
  const w = card.word
  return (
    <div data-pack-study={p.id} style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 640 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <button className="btn btn-ghost" data-pack-back onClick={close}><i className="ph ph-arrow-left" />{t('pk.all')}</button>
        <div style={{ fontSize: 15, fontWeight: 500 }}>{title(p)} · {t('pk.part', { k: p.part, n: p.parts })}</div>
        <button className="btn btn-secondary" data-pack-overview disabled={busy} onClick={() => backend.packWords(p.id).then(setOverview, () => setError(true))}><i className="ph ph-list-bullets" />{t('pk.overview')}</button>
        <span className="card-meta" data-pack-count style={{ marginLeft: 'auto' }}>{t('pk.progress', { done: p.added + p.known, total: p.total })}</span>
      </div>
      <div style={{ height: 6, borderRadius: 3, background: 'var(--color-neutral-800)', overflow: 'hidden' }}>
        <div style={{ width: `${pct(p)}%`, height: '100%', background: 'var(--color-accent)' }} />
      </div>
      {error && <div role="alert" style={{ fontSize: 13, color: 'var(--color-danger)' }}>{t('vocab.errGeneric')}</div>}
      {w ? (
        <div className="card elev-md" data-pack-word={w.word} style={{ padding: 24, gap: 12 }}>
          {w.image && <img src={w.image} alt="" referrerPolicy="no-referrer" style={{ alignSelf: 'flex-start', maxWidth: '100%', maxHeight: 160, objectFit: 'contain', background: '#fff', padding: 8, borderRadius: 16 }} />}
          <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 30, fontWeight: 500 }}>{w.word}</span>
            {w.pos && <span style={{ fontSize: 13, fontStyle: 'italic', color: 'var(--color-neutral-400)' }}>{pos(w.pos)}</span>}
            <span className="tag tag-neutral">{w.level}</span>
            <PronounceButtons word={w.word} />
          </div>
          {meaningOf(w) && <div style={{ fontSize: 15, overflowWrap: 'anywhere' }}>{meaningOf(w)}</div>}
          {englishUnder(w) && <div style={{ fontSize: 12, color: 'var(--color-neutral-400)', overflowWrap: 'anywhere' }}>{englishUnder(w)}</div>}
          {w.example && <div style={{ fontSize: 13, color: 'var(--color-accent-300)', overflowWrap: 'anywhere' }}>“{w.example}”</div>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
            <button className="btn btn-primary" data-pack-add disabled={busy} onClick={() => add(card)}><i className="ph ph-plus" />{t('pk.add')}</button>
            <button className="btn btn-secondary" data-pack-know disabled={busy} onClick={() => know(card)}><i className="ph ph-check" />{t('pk.know')}</button>
          </div>
        </div>
      ) : (
        <div className="card elev-md" data-pack-finished style={{ padding: 24, gap: 10 }}>
          <div style={{ fontSize: 18, fontWeight: 500 }}>{t('pk.finished')}</div>
          <div className="card-meta">{t('pk.finishedText', { added: p.added, known: p.known })}</div>
          <button className="btn btn-secondary" onClick={close} style={{ alignSelf: 'flex-start' }}>{t('pk.all')}</button>
        </div>
      )}
      {undo && <div data-pack-undo className="card-meta" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>{t('pk.knownNote', { word: undo.word })}<button className="btn btn-ghost" data-pack-undo-btn disabled={busy} onClick={back}>{t('pk.undo')}</button></div>}
      {overview && <WordsModal pack={p} words={overview} title={`${t('pk.overviewTitle')} · ${title(p)} · ${t('pk.part', { k: p.part, n: p.parts })}`} onClose={() => setOverview(null)} />}
      <div className="card-meta" data-pack-source style={{ fontSize: 11 }}>
        {t('pk.source')}: {p.url ? <a href={p.url} target="_blank" rel="noreferrer" style={{ color: 'var(--color-accent-300)' }}>{p.source}</a> : p.source}{p.license ? ` · ${p.license}` : ''}
      </div>
    </div>
  )
}

/** The words of a package, each with where the learner stands (used to look at a package before opening it, and from inside it). */
function WordsModal({ pack, words, title, onClose }: { pack: PackSummary; words: PackWord[]; title: string; onClose: () => void }) {
  const { t } = useI18n()
  const pos = (p: string) => ((POS_LIST as readonly string[]).includes(p) ? t(`pos.${p}` as Key) : p)
  return (
    <Modal title={title} onClose={onClose} width={520}>
      <div className="card-meta" data-overview-count>{t('pk.progress', { done: pack.added + pack.known, total: pack.total })}</div>
      <div data-pack-overview-list style={{ display: 'flex', flexDirection: 'column' }}>
        {words.map((o) => (
          <div key={o.id} data-overview-word={o.word} data-status={o.status} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: '1px solid var(--color-divider)', fontSize: 14 }}>
            <i className={`ph ${o.status === 'added' ? 'ph-check-circle' : o.status === 'known' ? 'ph-check' : 'ph-circle'}`} style={{ color: o.status === 'todo' ? 'var(--color-neutral-400)' : 'var(--color-accent)', fontSize: 18 }} />
            <span style={{ flex: 1 }}>{o.word}<span style={{ marginLeft: 8, fontSize: 12, fontStyle: 'italic', color: 'var(--color-neutral-400)' }}>{pos(o.pos)}</span></span>
            <span className="tag tag-neutral">{o.level}</span>
            <span className="card-meta" style={{ minWidth: 96, textAlign: 'right' }}>{t(`pk.st.${o.status}` as Key)}</span>
          </div>
        ))}
      </div>
    </Modal>
  )
}

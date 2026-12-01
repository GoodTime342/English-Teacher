import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import type { Backend } from '../backend'
import { useI18n, type Key } from '../i18n'
import { pictureProblem, type PictureProblem } from './image'
import type { PictureCandidate, PictureSource, VocabWord } from '../types'

const PICTURE_ERRORS: Record<PictureProblem, Key> = {
  search_quota: 'pic.errQuota', search_failed: 'pic.errSearch', rate_limited: 'pic.errRate', picture_search_off: 'pic.errOff', has_picture: 'pic.errHas',
  fetch_blocked: 'pic.errFetch', fetch_failed: 'pic.errFetch', fetch_not_image: 'pic.errFetch', fetch_too_big: 'pic.errFetch', no_picture_found: 'pic.errNone',
}

/** Pictures found on the web for a word, to choose from. The one picked is downloaded, shrunk and kept by the server. */
export default function PictureSearch({ backend, word, onClose, onChosen }: { backend: Backend; word: { id: number; word: string }; onClose: () => void; onChosen: (w: VocabWord) => void }) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<PictureCandidate[] | null>(null)
  const [provider, setProvider] = useState('')
  const [sources, setSources] = useState<PictureSource[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState<string | null>(null)
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set()) // results whose picture cannot be shown are left out
  const [error, setError] = useState<Key | null>(null)
  const box = useRef<HTMLInputElement>(null)

  const search = useCallback(async (q: string) => {
    setLoading(true)
    setError(null)
    try {
      const r = await backend.pictureCandidates(word.id, q)
      setItems(r.items)
      setBroken(new Set())
      setProvider(r.provider)
      setSources(r.sources ?? [])
      setQuery(r.query) // an empty search starts from the word and the first words of its meaning
    } catch (err) {
      setItems(null)
      setError(PICTURE_ERRORS[pictureProblem(err)])
    } finally {
      setLoading(false)
    }
  }, [backend, word.id])

  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- the first search, when the pop-up opens: loading data is what an effect is for
    search('')
  }, [search])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function choose(c: PictureCandidate) {
    setSaving(c.url)
    setError(null)
    try {
      onChosen(await backend.choosePicture(word.id, { url: c.url, credit: c.credit }))
    } catch (err) {
      setError(PICTURE_ERRORS[pictureProblem(err)])
    } finally {
      setSaving(null)
    }
  }
  const submit = (e: FormEvent) => (e.preventDefault(), search(query))

  return (
    <div data-picture-dialog style={{ position: 'fixed', inset: 0, zIndex: 50, background: 'rgba(0,0,0,.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="pic-title" className="card elev-lg" style={{ width: 'min(760px, 100%)', maxHeight: '90vh', overflowY: 'auto', padding: 20, gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
          <h3 id="pic-title" style={{ margin: 0, fontSize: 18 }}>{t('pic.title', { word: word.word })}</h3>
          <button className="btn btn-ghost" onClick={onClose}>{t('vocab.addClose')}</button>
        </div>
        <form onSubmit={submit} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input ref={box} data-picture-query className="input" aria-label={t('pic.query')} value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" spellCheck={false} style={{ flex: '1 1 220px' }} />
          <button type="submit" className="btn btn-secondary" disabled={loading || !query.trim()}><i className="ph ph-magnifying-glass" />{t('pic.search')}</button>
        </form>
        {loading && <div role="status" data-picture-loading style={{ color: 'var(--color-neutral-400)', fontSize: 13 }}>{t('pic.loading')}</div>}
        {error && <div role="alert" data-picture-error style={{ color: 'var(--color-danger)', fontSize: 13 }}>{t(error)}</div>}
        {!loading && items && items.every((c) => broken.has(c.url)) && <div data-picture-none style={{ color: 'var(--color-neutral-400)' }}>{t('pic.none')}</div>}
        {!loading && items && items.length === 0 && sources.length > 0 && (
          <div data-picture-sources className="card-meta">{t('pic.asked')} {sources.map((x) => `${x.source} (${x.error === 'search_quota' ? t('pic.srcQuota') : x.error ? t('pic.srcFailed') : t('pic.srcCount', { n: x.found })})`).join(', ')}</div>
        )}
        {items && items.some((c) => !broken.has(c.url)) && (
          <div data-candidates style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 10, opacity: saving ? 0.6 : 1 }}>
            {items.filter((c) => !broken.has(c.url)).map((c) => (
              <button key={c.url} className="card" data-candidate title={c.title} aria-label={`${t('pic.use')}: ${c.title}`} disabled={saving !== null} onClick={() => choose(c)} style={{ padding: 6, gap: 4, cursor: 'pointer', alignItems: 'center', flexDirection: 'column', outline: saving === c.url ? '2px solid var(--color-accent)' : undefined }}>
                <img src={c.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => (e.currentTarget.dataset.retried ? setBroken((s) => new Set(s).add(c.url)) : ((e.currentTarget.dataset.retried = '1'), (e.currentTarget.src = c.url)))} style={{ width: '100%', aspectRatio: '1 / 1', objectFit: 'cover', borderRadius: 10, background: '#fff' }} />
              </button>
            ))}
          </div>
        )}
        {saving && <div role="status" data-picture-saving style={{ fontSize: 13, color: 'var(--color-accent-300)' }}>{t('pic.saving')}</div>}
        {provider && !loading && <div className="card-meta" data-picture-provider>{t(provider === 'google' ? 'pic.fromGoogle' : provider === 'openverse' ? 'pic.fromOpenverse' : 'pic.fromOther')}</div>}
      </div>
    </div>
  )
}

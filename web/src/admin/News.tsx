import { useCallback, useEffect, useState } from 'react'
import type { Backend } from '../backend'
import { useI18n, type Key } from '../i18n'
import Segmented from '../ui/Segmented'
import type { AdminArticle } from '../types'
import { appendPage, nextOffset } from './newsPaging'

const FILTERS = ['all', 'shown', 'hidden'] as const
const LABEL: Record<(typeof FILTERS)[number], Key> = { all: 'adm.all', shown: 'adm.nShown', hidden: 'adm.sHidden' }

/** The news articles: hide one from learners, or show it again. */
export default function News({ backend }: { backend: Backend }) {
  const { t, locale } = useI18n()
  const [show, setShow] = useState<(typeof FILTERS)[number]>('all')
  const [query, setQuery] = useState('')
  const [q, setQ] = useState('') // what is searched for: the query after the typing stops
  const [rows, setRows] = useState<AdminArticle[]>([])
  const [total, setTotal] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)
  const [more, setMore] = useState(false) // whether the server has rows after the last page read
  const [busy, setBusy] = useState<number | null>(null)
  useEffect(() => {
    const id = window.setTimeout(() => setQ(query.trim()), 300)
    return () => window.clearTimeout(id)
  }, [query])
  const load = useCallback((offset: number) => backend.adminNews(show, offset, q).then((p) => (setTotal(p.total), setMore(offset + p.items.length < p.total), setRows((r) => (offset ? appendPage(r, p.items) : p.items)), setFailed(false)), () => setFailed(true)), [backend, show, q])
  useEffect(() => { void load(0) }, [load])

  async function toggle(a: AdminArticle) {
    setBusy(a.id)
    try {
      const next = await backend.adminHideArticle(a.id, !a.hidden)
      setRows((r) => r.map((x) => (x.id === next.id ? next : x)))
    } catch {
      setFailed(true)
    } finally {
      setBusy(null)
    }
  }

  if (failed) return <p role="alert" style={{ color: 'var(--color-danger)' }}>{t('adm.failed')}</p>
  return (
    <div data-admin-news style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <Segmented label={t('adm.tabNews')} value={show} onChange={setShow} options={FILTERS.map((s) => ({ value: s, label: t(LABEL[s]) }))} />
      <input data-news-search className="input" type="search" value={query} placeholder={t('adm.nSearch')} aria-label={t('adm.nSearch')} onChange={(e) => setQuery(e.target.value)} style={{ maxWidth: 360 }} />
      {total === null ? <p className="card-meta">{t('common.loading')}</p> : <div className="card-meta">{t('adm.nTotal', { n: total })}</div>}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id} data-news-row={a.id} data-hidden={a.hidden} style={{ borderTop: '1px solid var(--color-divider)', opacity: a.hidden ? 0.6 : 1 }}>
                <td style={{ padding: '8px' }}>
                  <a href={a.url} target="_blank" rel="noreferrer">{a.title}</a>{a.hidden && <span className="tag tag-neutral" style={{ marginLeft: 6 }}>{t('adm.sHidden')}</span>}
                  <div className="card-meta">{a.source_name} · {a.level} · {new Date(a.published_at).toLocaleDateString(locale)}</div>
                </td>
                <td style={{ padding: '8px', textAlign: 'right' }}><button type="button" className="btn btn-secondary" data-news-hide disabled={busy !== null} onClick={() => toggle(a)}><i className={`ph ${a.hidden ? 'ph-eye' : 'ph-eye-slash'}`} />{t(a.hidden ? 'adm.sShow' : 'adm.nHide')}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {more && <button type="button" className="btn btn-secondary" onClick={() => load(nextOffset(rows, show))} style={{ alignSelf: 'flex-start' }}>{t('adm.more')}</button>}
    </div>
  )
}

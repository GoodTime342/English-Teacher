import { useCallback, useEffect, useState } from 'react'
import type { Backend } from './backend'
import { useI18n, type Key } from './i18n'
import Segmented from './Segmented'
import type { AdminFeedback, AdminFeedbackPage, AdminOverview, AdminPerson, AdminUserRow, FeedbackStatus } from './types'

type Tab = 'overview' | 'feedback' | 'users'

const KIND: Record<AdminPerson['kind'], Key> = { google: 'adm.kindGoogle', password: 'adm.kindPassword', guest: 'adm.kindGuest', deleted: 'adm.kindDeleted' }

const who = (p: AdminPerson, anon: string) => `${p.name || anon} · ${p.ref || '—'}`

/** The admin pages: counts, the notes learners sent from the flag button, and the people using the app. A learner is only a first name, a level and
 *  the kind of account: the server sends nothing more, so there is no email, device id or anything they wrote or learned to see here. */
export default function Admin({ backend, sub, onSub }: { backend: Backend; sub: string | null; onSub: (s: string | null) => void }) {
  const { t } = useI18n()
  const tab: Tab = sub === 'overview' || sub === 'users' ? sub : 'feedback' // the tab is in the address (/admin/users)
  const setTab = (v: Tab) => onSub(v === 'feedback' ? null : v)
  return (
    <div data-admin style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 860 }}>
      <h1 style={{ margin: 0 }}>{t('adm.title')}</h1>
      <div className="card-meta">{t('adm.privacy')}</div>
      <Segmented label={t('adm.title')} value={tab} onChange={setTab} options={[{ value: 'feedback', label: t('adm.feedback') }, { value: 'overview', label: t('adm.overview') }, { value: 'users', label: t('adm.users') }]} />
      {tab === 'overview' && <Overview backend={backend} />}
      {tab === 'feedback' && <Feedbacks backend={backend} />}
      {tab === 'users' && <Users backend={backend} />}
    </div>
  )
}

function Overview({ backend }: { backend: Backend }) {
  const { t } = useI18n()
  const [o, setO] = useState<AdminOverview | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => { backend.adminOverview().then(setO, () => setFailed(true)) }, [backend])
  if (failed) return <p role="alert" style={{ color: 'var(--color-danger)' }}>{t('adm.failed')}</p>
  if (!o) return <p className="card-meta">{t('common.loading')}</p>
  const tiles: [string, number][] = [[t('adm.tUsers'), o.users], [t('adm.tActive'), o.active_7d], [t('adm.tNew'), o.new_7d], [t('adm.tFeedbackNew'), o.feedback_new], [t('adm.tFeedback'), o.feedback_total], [t('adm.kindGoogle'), o.kinds.google], [t('adm.kindPassword'), o.kinds.password], [t('adm.kindGuest'), o.kinds.guest]]
  return (
    <div data-admin-overview style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 12 }}>
      {tiles.map(([label, n]) => (
        <div key={label} className="card" style={{ padding: 14, gap: 4 }}>
          <div style={{ fontSize: 28, fontWeight: 600 }}>{n}</div>
          <div className="card-meta">{label}</div>
        </div>
      ))}
    </div>
  )
}

function Feedbacks({ backend }: { backend: Backend }) {
  const { t, locale } = useI18n()
  const [status, setStatus] = useState<FeedbackStatus | 'all'>('new')
  const [page, setPage] = useState<AdminFeedbackPage | null>(null)
  const [items, setItems] = useState<AdminFeedback[]>([])
  const [failed, setFailed] = useState(false)

  const load = useCallback(async (offset: number) => {
    try {
      const p = await backend.adminFeedback(status, offset)
      setPage(p)
      setItems((old) => (offset ? [...old, ...p.items] : p.items))
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [backend, status])
  useEffect(() => { setItems([]); setPage(null); void load(0) }, [load])

  async function mark(f: AdminFeedback, to: FeedbackStatus) {
    try {
      await backend.adminSetFeedback(f.id, to)
      await load(0)
    } catch {
      setFailed(true)
    }
  }
  async function remove(f: AdminFeedback) {
    if (!window.confirm(t('adm.confirmDelete'))) return
    try {
      await backend.adminDeleteFeedback(f.id)
      await load(0)
    } catch {
      setFailed(true)
    }
  }

  const c = page?.counts
  const opts: { value: FeedbackStatus | 'all'; label: string }[] = [{ value: 'new', label: `${t('adm.sNew')}${c ? ` (${c.new})` : ''}` }, { value: 'read', label: `${t('adm.sRead')}${c ? ` (${c.read})` : ''}` }, { value: 'done', label: `${t('adm.sDone')}${c ? ` (${c.done})` : ''}` }, { value: 'all', label: t('adm.sAll') }]
  return (
    <div data-admin-feedback style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <Segmented label={t('adm.feedback')} value={status} onChange={setStatus} options={opts} />
      {failed && <p role="alert" style={{ color: 'var(--color-danger)' }}>{t('adm.failed')}</p>}
      {page && items.length === 0 && !failed && <p className="card-meta" data-admin-empty>{t('adm.noFeedback')}</p>}
      {items.map((f) => (
        <article key={f.id} className="card" data-feedback-item={f.id} data-status={f.status} style={{ padding: 14, gap: 8 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className="tag tag-neutral">{t(`fb.${f.category}` as Key)}</span>
            <strong style={{ fontSize: 14 }}>{who(f.person, t('adm.anon'))}</strong>
            <span className="card-meta">{f.person.level} · {t(KIND[f.person.kind])}</span>
            <span className="card-meta" style={{ marginLeft: 'auto' }}>{new Date(f.created_at).toLocaleString(locale)}</span>
          </div>
          <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 14, lineHeight: 1.5 }}>{f.message}</div>
          {f.images.length > 0 && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {f.images.map((u, i) => <a key={u} href={u} target="_blank" rel="noopener noreferrer" data-feedback-image><img src={u} alt={t('fb.shot', { n: i + 1 })} loading="lazy" style={{ height: 96, maxWidth: 200, objectFit: 'cover', borderRadius: 10, border: '1px solid var(--color-divider)' }} /></a>)}
            </div>
          )}
          <div className="card-meta">{f.page || '—'}{f.version ? ` · v${f.version}` : ''}</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {f.status === 'new' && <button type="button" className="btn btn-secondary" data-mark="read" onClick={() => mark(f, 'read')}>{t('adm.markRead')}</button>}
            {f.status !== 'done' && <button type="button" className="btn btn-secondary" data-mark="done" onClick={() => mark(f, 'done')}><i className="ph ph-check" />{t('adm.markDone')}</button>}
            {f.status !== 'new' && <button type="button" className="btn btn-ghost" data-mark="new" onClick={() => mark(f, 'new')}>{t('adm.reopen')}</button>}
            <button type="button" className="btn btn-ghost" data-delete onClick={() => remove(f)} aria-label={t('adm.delete')}><i className="ph ph-trash" /></button>
          </div>
        </article>
      ))}
      {page && items.length < page.total && <button type="button" className="btn btn-secondary" data-more onClick={() => load(items.length)} style={{ alignSelf: 'flex-start' }}>{t('adm.more')}</button>}
    </div>
  )
}

function Users({ backend }: { backend: Backend }) {
  const { t } = useI18n()
  const [rows, setRows] = useState<AdminUserRow[]>([])
  const [total, setTotal] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)
  const load = useCallback((offset: number) => backend.adminUsers(offset).then((p) => (setTotal(p.total), setRows((r) => (offset ? [...r, ...p.items] : p.items))), () => setFailed(true)), [backend])
  useEffect(() => { void load(0) }, [load])
  if (failed) return <p role="alert" style={{ color: 'var(--color-danger)' }}>{t('adm.failed')}</p>
  if (total === null) return <p className="card-meta">{t('common.loading')}</p>
  return (
    <div data-admin-users style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="card-meta">{t('adm.usersTotal', { n: total })}</div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ textAlign: 'left', color: 'var(--color-neutral-400)' }}>
              {(['adm.cName', 'adm.cLevel', 'adm.cKind', 'adm.cJoined', 'adm.cActive', 'adm.cWords'] as Key[]).map((k) => <th key={k} style={{ padding: '6px 8px', fontWeight: 500 }}>{t(k)}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.ref} data-user-row style={{ borderTop: '1px solid var(--color-divider)' }}>
                <td style={{ padding: '8px' }}>{who(u, t('adm.anon'))}</td>
                <td style={{ padding: '8px' }}>{u.level}</td>
                <td style={{ padding: '8px' }}>{t(KIND[u.kind])}</td>
                <td style={{ padding: '8px' }}>{u.joined}</td>
                <td style={{ padding: '8px' }}>{u.last_active || '—'}</td>
                <td style={{ padding: '8px' }}>{u.words}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length < total && <button type="button" className="btn btn-secondary" onClick={() => load(rows.length)} style={{ alignSelf: 'flex-start' }}>{t('adm.more')}</button>}
    </div>
  )
}

import FindPictures from '../pictures/FindPictures'
import TeacherVoices from './TeacherVoices'
import Orders from './Orders'
import Scenarios from './Scenarios'
import Words from './Words'
import Questions from './Questions'
import Personas from './Personas'
import News from './News'
import { useCallback, useEffect, useState, type ClipboardEvent, type MouseEvent } from 'react'
import type { Backend } from '../backend'
import { useI18n, type Key } from '../i18n'
import { pathFor } from '../shell/route'
import Modal from '../ui/Modal'
import { NAME_RE, formatVariables, parseVariables } from './pasteVariables'
import Segmented from '../ui/Segmented'
import type { AdminDay, AdminFeedback, AdminFeedbackPage, AdminKey, AdminKeys, AdminKeysSaved, AdminLogPage, AdminOverview, AdminPerson, AdminUserRow, FeedbackStatus } from '../types'
import './admin.css'

const TABS = {
  overview: { label: 'adm.overview', icon: 'squares-four' },
  feedback: { label: 'adm.feedback', icon: 'chat-text' },
  users: { label: 'adm.users', icon: 'users', intro: 'adm.privacy' },
  orders: { label: 'adm.tabOrders', icon: 'receipt' },
  scenarios: { label: 'adm.tabScenarios', icon: 'chats-circle' },
  words: { label: 'adm.tabWords', icon: 'book-open' },
  questions: { label: 'adm.tabQuestions', icon: 'exam' },
  news: { label: 'adm.tabNews', icon: 'newspaper' },
  teachers: { label: 'adm.tabTeachers', icon: 'chalkboard-teacher' },
  voices: { label: 'adm.tabVoices', icon: 'waveform', intro: 'adm.voiceIntro' },
  log: { label: 'adm.tabLog', icon: 'list-bullets' },
  keys: { label: 'adm.tabKeys', icon: 'key', intro: 'adm.keysIntro' },
} satisfies Record<string, { label: Key; icon: string; intro?: Key }>
type Tab = keyof typeof TABS

const GROUPS: { label?: Key; tabs: Tab[] }[] = [
  { tabs: ['overview'] },
  { label: 'adm.navOperations', tabs: ['feedback', 'users', 'orders'] },
  { label: 'adm.navContent', tabs: ['scenarios', 'words', 'questions', 'news'] },
  { label: 'adm.navTeaching', tabs: ['teachers', 'voices'] },
  { label: 'adm.navSystem', tabs: ['log', 'keys'] },
]
const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']

const KIND: Record<AdminPerson['kind'], Key> = { google: 'adm.kindGoogle', password: 'adm.kindPassword', guest: 'adm.kindGuest', deleted: 'adm.kindDeleted' }

const who = (p: AdminPerson, anon: string) => `${p.name || anon} · ${p.ref || '—'}`

export default function Admin({ backend, sub, onSub }: { backend: Backend; sub: string | null; onSub: (s: string | null) => void }) {
  const { t } = useI18n()
  const tab = sub && Object.hasOwn(TABS, sub) ? sub as Tab : 'feedback'
  const page = TABS[tab]

  function setTab(value: Tab) {
    if (value === tab) return
    onSub(value === 'feedback' ? null : value)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }

  function followLink(event: MouseEvent<HTMLAnchorElement>, value: Tab) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    setTab(value)
  }

  return (
    <div data-admin className="adm-layout">
      <nav className="adm-sidebar" aria-label={t('adm.menu')}>
        <div className="adm-sidebar-title">
          <span className="adm-menu-icon" aria-hidden><i className="ph ph-shield-check" /></span>
          {t('adm.title')}
        </div>
        {GROUPS.map(({ label, tabs }) => (
          <div className="adm-nav-group" key={tabs[0]}>
            {label && <div className="adm-nav-label">{t(label)}</div>}
            <ul aria-label={label && t(label)}>
              {tabs.map((value) => (
                <li key={value}>
                  <a className="adm-nav-link" href={pathFor('admin', null, value)} aria-current={tab === value ? 'page' : undefined} onClick={(event) => followLink(event, value)}>
                    <i className={`ph ph-${TABS[value].icon}`} aria-hidden />
                    {t(TABS[value].label)}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <div className="adm-menu-compact">
        <label htmlFor="admin-section">
          <span className="adm-menu-icon" aria-hidden><i className="ph ph-shield-check" /></span>
          {t('adm.menu')}
        </label>
        <select id="admin-section" className="input" value={tab} onChange={(event) => setTab(event.target.value as Tab)}>
          {GROUPS.map(({ label, tabs }) => {
            const options = tabs.map((value) => <option key={value} value={value}>{t(TABS[value].label)}</option>)
            return label ? <optgroup key={label} label={t(label)}>{options}</optgroup> : options
          })}
        </select>
      </div>
      <div className="adm-content">
        <header className="page-head adm-page-head">
          <h1>{t(page.label)}</h1>
          {'intro' in page && <p>{t(page.intro)}</p>}
        </header>
        {tab === 'overview' && <Overview backend={backend} />}
        {tab === 'feedback' && <Feedbacks backend={backend} />}
        {tab === 'users' && <Users backend={backend} />}
        {tab === 'orders' && <Orders backend={backend} />}
        {tab === 'scenarios' && <Scenarios backend={backend} />}
        {tab === 'words' && <Words backend={backend} />}
        {tab === 'questions' && <Questions backend={backend} />}
        {tab === 'teachers' && <Personas backend={backend} />}
        {tab === 'news' && <News backend={backend} />}
        {tab === 'log' && <ActionLog backend={backend} />}
        {tab === 'keys' && <Keys backend={backend} />}
        {tab === 'keys' && <FindPictures backend={backend} />}
        {tab === 'voices' && <TeacherVoices backend={backend} />}
      </div>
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
  const vnd = (n: number) => `${n.toLocaleString('vi-VN')} đ`
  const tiles: [string, string | number, string?][] = [
    [t('adm.tUsers'), o.users], [t('adm.tActive'), o.active_7d], [t('adm.tNew'), o.new_7d], [t('adm.tPremium'), o.premium ?? 0],
    [t('adm.tRevenue'), vnd(o.paid_30d?.amount ?? 0), t('adm.tOrders', { n: o.paid_30d?.orders ?? 0 })], [t('adm.tFeedbackNew'), o.feedback_new, t('adm.tFeedbackAll', { n: o.feedback_total })],
  ]
  const days = o.days ?? []
  const kinds: [Key, number, string][] = [['adm.kindGoogle', o.kinds.google, 'var(--color-accent)'], ['adm.kindPassword', o.kinds.password, 'var(--color-ok)'], ['adm.kindGuest', o.kinds.guest, 'var(--color-sunk-strong, #d9c9ae)']]
  return (
    <div data-admin-overview className="adm-dash">
      <div className="adm-tiles">
        {tiles.map(([label, n, sub]) => (
          <div key={label} className="adm-tile">
            <div className="adm-tile-n">{n}</div>
            <div className="card-meta">{label}</div>
            {sub && <div className="adm-tile-sub">{sub}</div>}
          </div>
        ))}
      </div>
      {days.length > 0 && (
        <div className="adm-charts">
          <DayChart days={days} pick={(d) => d.active} title={t('adm.chActive')} color="var(--color-accent)" />
          <DayChart days={days} pick={(d) => d.joined} title={t('adm.chJoined')} color="var(--color-ok)" />
          <DayChart days={days} pick={(d) => d.minutes} title={t('adm.chMinutes')} color="#4a56e2" />
          <DayChart days={days} pick={(d) => d.reviews} title={t('adm.chReviews')} color="#c8902a" />
        </div>
      )}
      <section className="adm-panel" aria-label={t('adm.chKinds')}>
        <h3>{t('adm.chKinds')}</h3>
        <div className="adm-stack" role="img" aria-label={kinds.map(([k, n]) => `${t(k)} ${n}`).join(', ')}>
          {kinds.map(([k, n, c]) => n > 0 && <span key={k} style={{ flex: n, background: c }} />)}
        </div>
        <div className="adm-legend">{kinds.map(([k, n, c]) => <span key={k}><i style={{ background: c }} />{t(k)} <b>{n}</b> · {o.users ? Math.round((n / o.users) * 100) : 0}%</span>)}</div>
      </section>
    </div>
  )
}

/** One number a day for the last 30 days, as bars: the total and the busiest day above, the first and last dates below, each day's value on hover. */
function DayChart({ days, pick, title, color }: { days: AdminDay[]; pick: (d: AdminDay) => number; title: string; color: string }) {
  const { locale } = useI18n()
  const values = days.map(pick)
  const max = Math.max(1, ...values)
  const total = values.reduce((a, b) => a + b, 0)
  const label = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short' })
  return (
    <section className="adm-panel" aria-label={title}>
      <div className="adm-panel-head"><h3>{title}</h3><span><b>{total.toLocaleString(locale)}</b> · 30d</span></div>
      <div className="adm-bars" role="img" aria-label={`${title}: ${days.map((d, i) => `${label(d.day)} ${values[i]}`).join(', ')}`}>
        <span className="adm-max">{max}</span>
        {days.map((d, i) => (
          <span key={d.day} className="adm-bar" title={`${label(d.day)}: ${values[i]}`}>
            <span style={{ height: `${(values[i] / max) * 100}%`, background: color }} />
          </span>
        ))}
      </div>
      <div className="adm-axis"><span>{label(days[0].day)}</span><span>{label(days[days.length - 1].day)}</span></div>
    </section>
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
  // eslint-disable-next-line react/set-state-in-effect -- loading the notes when the page opens or the filter changes: what an effect is for
  useEffect(() => { void load(0) }, [load])
  // a new filter starts from an empty list (not the old filter's notes) while its own notes load
  const filter = (to: FeedbackStatus | 'all') => { setItems([]); setPage(null); setStatus(to) }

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
      <Segmented label={t('adm.feedback')} value={status} onChange={filter} options={opts} />
      {failed && <p role="alert" style={{ color: 'var(--color-danger)' }}>{t('adm.failed')}</p>}
      {page && items.length === 0 && !failed && <p className="card-meta" data-admin-empty>{t('adm.noFeedback')}</p>}
      {items.map((f) => (
        <article key={f.id} className="card" data-feedback-item={f.id} data-status={f.status} style={{ padding: 14, gap: 8 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className="tag tag-neutral">{t(`fb.${f.category}` as Key)}</span>
            <strong style={{ fontSize: 14 }}>{who(f.person, t('adm.anon'))}</strong>
            {f.person.email && <span className="card-meta" data-person-email style={{ overflowWrap: 'anywhere' }}>{f.person.email}</span>}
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
  const [query, setQuery] = useState('')
  const [q, setQ] = useState('') // what is searched for: the query after the typing stops
  const [editing, setEditing] = useState<AdminUserRow | null>(null)
  useEffect(() => {
    const id = window.setTimeout(() => setQ(query.trim()), 300)
    return () => window.clearTimeout(id)
  }, [query])
  const load = useCallback((offset: number) => backend.adminUsers(offset, q).then((p) => (setTotal(p.total), setRows((r) => (offset ? [...r, ...p.items] : p.items)), setFailed(false)), () => setFailed(true)), [backend, q])
  useEffect(() => { void load(0) }, [load])
  if (failed) return <p role="alert" style={{ color: 'var(--color-danger)' }}>{t('adm.failed')}</p>
  return (
    <div data-admin-users style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <input data-user-search className="input" type="search" value={query} placeholder={t('adm.search')} aria-label={t('adm.search')} onChange={(e) => setQuery(e.target.value)} style={{ maxWidth: 360 }} />
      {total === null ? <p className="card-meta">{t('common.loading')}</p> : <div className="card-meta">{t('adm.usersTotal', { n: total })}</div>}
      {total === 0 && <p className="card-meta" data-admin-empty>{t('adm.noUsers')}</p>}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ textAlign: 'left', color: 'var(--color-neutral-400)' }}>
              {(['adm.cName', 'adm.cEmail', 'adm.cLevel', 'adm.cKind', 'adm.cJoined', 'adm.cActive', 'adm.cWords'] as Key[]).map((k) => <th key={k} style={{ padding: '6px 8px', fontWeight: 500 }}>{t(k)}</th>)}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.id} data-user-row={u.ref} data-disabled={u.disabled} style={{ borderTop: '1px solid var(--color-divider)', opacity: u.disabled ? 0.6 : 1 }}>
                <td style={{ padding: '8px' }}>{who(u, t('adm.anon'))}{u.disabled && <span className="tag tag-neutral" style={{ marginLeft: 6 }}>{t('adm.suspendedTag')}</span>}{isPremium(u) && <span className="tag tag-accent" data-premium-tag style={{ marginLeft: 6 }}>Premium</span>}{u.protected && <span className="tag tag-accent" style={{ marginLeft: 6 }}>{t('adm.adminTag')}</span>}</td>
                <td data-user-email style={{ padding: '8px', overflowWrap: 'anywhere' }}>{u.email || '—'}</td>
                <td style={{ padding: '8px' }}>{u.level}</td>
                <td style={{ padding: '8px' }}>{t(KIND[u.kind])}</td>
                <td style={{ padding: '8px' }}>{u.joined}</td>
                <td style={{ padding: '8px' }}>{u.last_active || '—'}</td>
                <td style={{ padding: '8px' }}>{u.words}</td>
                <td style={{ padding: '8px', textAlign: 'right' }}>{!u.protected && <button type="button" className="btn btn-secondary" data-user-edit onClick={() => setEditing(u)}>{t('adm.edit')}</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {total !== null && rows.length < total && <button type="button" className="btn btn-secondary" onClick={() => load(rows.length)} style={{ alignSelf: 'flex-start' }}>{t('adm.more')}</button>}
      {editing && <UserEditor backend={backend} user={editing} onClose={() => setEditing(null)} onChanged={(u) => setRows((r) => r.map((x) => (x.id === u.id ? u : x)))} onDeleted={(id) => (setRows((r) => r.filter((x) => x.id !== id)), setTotal((n) => (n === null ? n : n - 1)), setEditing(null))} />}
    </div>
  )
}

const PROBLEM: Record<string, Key> = { cannot_target_admin: 'adm.errAdmin', account_required: 'adm.errGuest', confirm_mismatch: 'adm.errConfirm', name_empty: 'adm.errName' }
const problemOf = (err: unknown): Key => {
  const m = String((err as Error).message ?? '')
  return (Object.keys(PROBLEM).find((k) => m.includes(k)) ? PROBLEM[Object.keys(PROBLEM).find((k) => m.includes(k))!] : 'adm.failed') as Key
}

const isPremium = (u: AdminUserRow) => u.premium_until !== null && new Date(u.premium_until) > new Date()

/** One learner: rename, change the level, give or take away Premium, suspend or restore, or delete (which asks for the learner's code to be typed). */
function UserEditor({ backend, user, onClose, onChanged, onDeleted }: { backend: Backend; user: AdminUserRow; onClose: () => void; onChanged: (u: AdminUserRow) => void; onDeleted: (id: string) => void }) {
  const { t, locale } = useI18n()
  const [current, setCurrent] = useState(user)
  const [days, setDays] = useState('30')
  const [ending, setEnding] = useState(false) // ending Premium takes a second press
  const [name, setName] = useState(user.name)
  const [level, setLevel] = useState(user.level)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ ok: boolean; text: Key } | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [typed, setTyped] = useState('')

  async function change(send: () => Promise<AdminUserRow>) {
    setBusy(true)
    setNote(null)
    try {
      const u = await send()
      setCurrent(u)
      onChanged(u)
      setNote({ ok: true, text: 'adm.saved' })
    } catch (err) {
      setNote({ ok: false, text: problemOf(err) })
    } finally {
      setBusy(false)
    }
  }
  const patch = (body: { name?: string; level?: string; disabled?: boolean }) => change(() => backend.adminEditUser(current.id, body))
  const grant = Number(days)
  const grantOk = Number.isInteger(grant) && grant >= 1 && grant <= 366
  const save = () => patch({ ...(name.trim() && name.trim() !== current.name ? { name: name.trim() } : {}), ...(level !== current.level ? { level } : {}) })
  async function remove() {
    setBusy(true)
    setNote(null)
    try {
      await backend.adminDeleteUser(current.id, typed.trim())
      onDeleted(current.id)
    } catch (err) {
      setNote({ ok: false, text: problemOf(err) })
      setBusy(false)
    }
  }

  return (
    <Modal title={deleting ? t('adm.deleteTitle') : t('adm.editTitle')} onClose={onClose} width={480}>
      <div data-user-editor={current.ref} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ fontSize: 14, overflowWrap: 'anywhere' }}><strong>{current.email || '—'}</strong> <span className="card-meta">· {current.ref} · {t(KIND[current.kind])}</span></div>
        {deleting ? (
          <>
            <div role="alert" style={{ fontSize: 14, lineHeight: 1.5, color: 'var(--color-danger)' }}>{t('adm.deleteWarn')}</div>
            <label htmlFor="del-ref" style={{ fontSize: 14 }}>{t('adm.typeRef', { ref: current.ref })}</label>
            <input id="del-ref" data-delete-ref className="input" autoComplete="off" autoCapitalize="none" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} />
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-primary" data-delete-go disabled={busy || typed.trim() !== current.ref} onClick={remove} style={{ background: 'var(--color-danger)' }}><i className="ph ph-trash" />{t('adm.deleteGo')}</button>
              <button type="button" className="btn btn-ghost" onClick={() => (setDeleting(false), setTyped(''), setNote(null))}>{t('adm.cancel')}</button>
            </div>
          </>
        ) : (
          <>
            <div className="field">
              <label htmlFor="ed-name">{t('adm.fName')}</label>
              <input id="ed-name" data-edit-name className="input" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
              <div className="card-meta" style={{ marginTop: 4 }}>{t('adm.fNameHint')}</div>
            </div>
            <div className="field">
              <label htmlFor="ed-level">{t('adm.fLevel')}</label>
              <select id="ed-level" data-edit-level className="input" value={level} onChange={(e) => setLevel(e.target.value)}>{LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}</select>
              <div className="card-meta" style={{ marginTop: 4 }}>{t('adm.fLevelHint')}</div>
            </div>
            <button type="button" className="btn btn-primary" data-edit-save disabled={busy} onClick={save} style={{ alignSelf: 'flex-start' }}>{t('adm.save')}</button>
            <hr style={{ border: 0, borderTop: '1px solid var(--color-divider)', width: '100%' }} />
            <div className="field" data-edit-premium>
              <label htmlFor="ed-days">{t('adm.fPremium')}</label>
              <div className="card-meta" style={{ marginBottom: 6 }}>{isPremium(current) ? t('adm.premiumUntil', { date: new Date(current.premium_until!).toLocaleDateString(locale) }) : t('adm.premiumNone')}</div>
              {current.kind === 'guest' ? <div className="card-meta">{t('adm.errGuest')}</div> : (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input id="ed-days" data-premium-days className="input" type="number" min={1} max={366} value={days} onChange={(e) => setDays(e.target.value)} style={{ width: 90 }} />
                  <button type="button" className="btn btn-secondary" data-premium-give disabled={busy || !grantOk} onClick={() => (setEnding(false), change(() => backend.adminGivePremium(current.id, grant)))}>{t('adm.premiumGive')}</button>
                  {isPremium(current) && <button type="button" className="btn btn-ghost" data-premium-take disabled={busy} style={{ color: 'var(--color-danger)' }} onClick={() => (ending ? (setEnding(false), change(() => backend.adminTakePremium(current.id))) : setEnding(true))}>{t(ending ? 'adm.premiumTakeSure' : 'adm.premiumTake')}</button>}
                </div>
              )}
            </div>
            <hr style={{ border: 0, borderTop: '1px solid var(--color-divider)', width: '100%' }} />
            <div className="card-meta">{t('adm.suspendHint')}</div>
            <button type="button" className="btn btn-secondary" data-edit-suspend disabled={busy} onClick={() => patch({ disabled: !current.disabled })} style={{ alignSelf: 'flex-start' }}><i className={`ph ${current.disabled ? 'ph-lock-open' : 'ph-lock'}`} />{t(current.disabled ? 'adm.restore' : 'adm.suspend')}</button>
            <button type="button" className="btn btn-ghost" data-edit-delete disabled={busy} onClick={() => (setDeleting(true), setNote(null))} style={{ alignSelf: 'flex-start', color: 'var(--color-danger)' }}><i className="ph ph-trash" />{t('adm.deleteUser')}</button>
          </>
        )}
        {note && <div role={note.ok ? 'status' : 'alert'} data-edit-note={note.ok ? 'ok' : 'error'} style={{ fontSize: 13, color: note.ok ? 'var(--color-accent-300)' : 'var(--color-danger)' }}>{t(note.text)}</div>}
      </div>
    </Modal>
  )
}

const LOG_PAGE = 50

function ActionLog({ backend }: { backend: Backend }) {
  const { t, locale } = useI18n()
  const [page, setPage] = useState<AdminLogPage | null>(null)
  const [offset, setOffset] = useState(0)
  const [failed, setFailed] = useState(false)
  useEffect(() => { backend.adminLog(offset, LOG_PAGE).then(setPage, () => setFailed(true)) }, [backend, offset])
  if (failed) return <p role="alert" style={{ color: 'var(--color-danger)' }}>{t('adm.failed')}</p>
  if (!page) return <p className="card-meta">{t('common.loading')}</p>
  if (page.total === 0) return <p className="card-meta" data-admin-empty>{t('adm.logEmpty')}</p>
  const pages = Math.ceil(page.total / LOG_PAGE)
  const at = Math.floor(offset / LOG_PAGE) + 1
  const pager = (
    <div className="adm-pager" data-log-pager>
      <span className="card-meta">{t('adm.logRange', { from: offset + 1, to: Math.min(offset + LOG_PAGE, page.total), total: page.total })}</span>
      <button type="button" className="btn btn-secondary btn-sm" data-log-prev disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - LOG_PAGE))} aria-label={t('adm.prev')}><i className="ph ph-caret-left" /></button>
      <span className="adm-pager-n">{at} / {pages}</span>
      <button type="button" className="btn btn-secondary btn-sm" data-log-next disabled={at >= pages} onClick={() => setOffset(offset + LOG_PAGE)} aria-label={t('adm.next')}><i className="ph ph-caret-right" /></button>
    </div>
  )
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {pager}
      <ul data-admin-log className="adm-log">
        {page.items.map((i, n) => (
          <li key={`${offset}-${n}`} data-log-action={i.action}>
            <span className="adm-log-when">{new Date(i.at).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })}</span>
            <span className={`adm-log-act adm-act-${i.action}`}>{t(`adm.act.${i.action}` as Key)}</span>
            <span className="adm-log-what">{t('adm.logLine', { admin: i.admin, action: t(`adm.act.${i.action}` as Key), target: i.target })}{i.detail && i.action !== 'delete' && i.action !== 'suspend' && i.action !== 'restore' ? ` → ${i.detail}` : ''}</span>
          </li>
        ))}
      </ul>
      {pages > 1 && pager}
    </div>
  )
}

const SOURCE: Record<AdminKey['source'], Key> = { admin: 'adm.keySourceAdmin', env: 'adm.keySourceEnv', none: 'adm.keySourceNone' }
const REDEPLOY: Record<AdminKeysSaved['deploy'], Key> = { started: 'adm.redeployStarted', cooldown: 'adm.redeployCooldown', not_configured: 'adm.keysNoHook', rejected: 'adm.redeployRejected', failed: 'adm.redeployFailed' }
const MOST_AT_ONCE = 100 // what the server takes in one request
const REVEAL_SECONDS = 30 // how long a revealed value stays on the screen
const SAVED: Record<AdminKeysSaved['deploy'], Key> = { started: 'adm.keysSavedDeploy', cooldown: 'adm.keysSavedCooldown', not_configured: 'adm.keysSavedNoHook', rejected: 'adm.keysSavedHookRejected', failed: 'adm.keysSavedHookFailed' }

type VarRow = { id: number; name: string; value: string }
let nextRowId = 0
const emptyRow = (): VarRow => ({ id: ++nextRowId, name: '', value: '' })

/** The API keys (/env). A value is only ever typed here and sent to the server: the server never sends one back, so the boxes start empty and
 *  a key shows as set, where it comes from and its last characters. Saving asks Render to redeploy (when the server has a deploy hook). */
function Keys({ backend }: { backend: Backend }) {
  const { t, locale } = useI18n()
  const [keys, setKeys] = useState<AdminKeys | null>(null)
  const [failed, setFailed] = useState(false)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [shown, setShown] = useState<Record<string, boolean>>({}) // which boxes show what is being typed (never a saved value)
  const [vars, setVars] = useState<VarRow[]>(() => [emptyRow()]) // new variables, one row each (like Railway's "New Variable")
  const [varMode, setVarMode] = useState<'rows' | 'raw'>('rows') // ... or all of them as text, one NAME=value per line
  const [raw, setRaw] = useState('')
  const [varsHidden, setVarsHidden] = useState(false) // what is typed for a new variable shows, unless the admin hides it (a shared screen)
  const [confirm, setConfirm] = useState<{ kind: 'save' } | { kind: 'redeploy' } | { kind: 'clear'; name: string } | { kind: 'reveal'; name: string } | null>(null)
  const [revealed, setRevealed] = useState<{ name: string; value: string; left: number } | null>(null) // a saved value on the screen, for a few seconds
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  useEffect(() => { backend.adminKeys().then(setKeys, () => setFailed(true)) }, [backend])
  const revealedName = revealed?.name
  useEffect(() => { // counts the seconds and hides the value; leaving the page throws it away
    if (!revealedName) return
    const id = window.setInterval(() => setRevealed((r) => (r && r.left > 1 ? { ...r, left: r.left - 1 } : null)), 1000)
    return () => window.clearInterval(id)
  }, [revealedName])
  if (failed) return <p role="alert" style={{ color: 'var(--color-danger)' }}>{t('adm.failed')}</p>
  if (!keys) return <p className="card-meta">{t('common.loading')}</p>

  const filled = Object.entries(draft).filter(([, v]) => v.trim() !== '')
  const usedRows = vars.filter((r) => r.name !== '' || r.value.trim() !== '') // a row left blank is not a variable
  const rowProblem = (r: VarRow): 'name' | 'empty' | null => (!NAME_RE.test(r.name) ? 'name' : r.value.trim() === '' ? 'empty' : null)
  const rowProblems = usedRows.filter((r) => rowProblem(r) !== null).length
  const parsed = parseVariables(raw)
  const added: [string, string][] = varMode === 'raw' ? parsed.entries : usedRows.filter((r) => rowProblem(r) === null).map((r) => [r.name, r.value])
  const addProblems = varMode === 'raw' ? parsed.problems.length : rowProblems
  const payload = [...new Map<string, string>([...filled, ...added]).entries()] // one list; a name typed twice counts once (the last one)
  const blocked = addProblems > 0 || payload.length > MOST_AT_ONCE
  const repeated = new Set(added.map(([n]) => n).filter((n, i, all) => all.indexOf(n) !== i))
  const setRow = (id: number, change: Partial<VarRow>) => setVars((rows) => rows.map((r) => (r.id === id ? { ...r, ...change } : r)))
  const removeRow = (id: number) => setVars((rows) => (rows.length > 1 ? rows.filter((r) => r.id !== id) : [emptyRow()]))
  function pasteIntoRow(id: number, e: ClipboardEvent<HTMLInputElement>) { // pasting NAME=value lines into a name box fills one row each
    const text = e.clipboardData.getData('text')
    if (!text.includes('=')) return
    const p = parseVariables(text)
    if (p.entries.length === 0 || p.problems.length > 0) return // not an environment file: the box takes the text as typed
    e.preventDefault()
    setVars((rows) => {
      const at = rows.findIndex((r) => r.id === id)
      const fresh = p.entries.map(([name, value]) => ({ ...emptyRow(), name, value }))
      return [...rows.slice(0, at), ...fresh, ...rows.slice(at + 1)]
    })
  }
  function switchMode(next: 'rows' | 'raw') {
    if (next === varMode) return
    if (next === 'raw') {
      setRaw(formatVariables(usedRows.map((r) => [r.name, r.value])))
    } else {
      if (parsed.problems.length > 0) return // the alert under the text says which lines to fix first
      setVars(parsed.entries.length > 0 ? parsed.entries.map(([name, value]) => ({ ...emptyRow(), name, value })) : [emptyRow()])
    }
    setVarMode(next)
  }
  const groups = keys.items.reduce<Record<string, AdminKey[]>>((acc, k) => ({ ...acc, [k.group]: [...(acc[k.group] ?? []), k] }), {})
  const problem = (e: unknown): string => {
    const m = String(e)
    const name = /"name":"([A-Z][A-Z0-9_]*)"/.exec(m)?.[1] // which variable the server refused (it never sends a value back)
    if (name && m.includes('url_needs_keys')) return t('adm.urlNeedsKeys', { name })
    if (name && m.includes('reserved_key')) return t('adm.varReservedName', { name })
    if (name && m.includes('invalid_value')) return t('adm.varInvalidName', { name })
    if (name && m.includes('bad_name')) return `${name}: ${t('adm.varBad')}`
    return m.includes('too_many_reveals') ? t('adm.revealLimit') : m.includes('cannot_decrypt') ? t('adm.revealCannot') : m.includes('not_revealable') ? t('adm.revealNever') : m.includes('not_set') ? t('adm.revealNone') : m.includes('reserved_key') ? t('adm.varReserved') : m.includes('bad_name') ? t('adm.varBad') : m.includes('invalid_value') ? t('adm.varInvalid') : m.includes('bad_value') ? t('adm.varLineBreak') : m.includes('too_many') ? t('adm.varTooMany') : m.includes('422') ? t('adm.keysRefused') : m.includes('503') ? t('adm.keysOff') : t('adm.failed')
  }

  async function run(action: () => Promise<AdminKeysSaved>, done: (r: AdminKeysSaved) => string) {
    setBusy(true)
    setNote(null)
    try {
      const r = await action()
      setKeys(r)
      setDraft({}) // the typed values leave the page as soon as they are saved
      setShown({})
      setVars([emptyRow()])
      setRaw('')
      setNote({ ok: true, text: done(r) })
    } catch (e) {
      setNote({ ok: false, text: problem(e) })
    } finally {
      setBusy(false)
      setConfirm(null)
    }
  }
  const save = () => run(() => backend.adminSaveKeys(Object.fromEntries(payload.map(([k, v]) => [k, v.trim()]))), (r) => t(SAVED[r.deploy]))
  const clear = (name: string) => run(() => backend.adminClearKey(name), () => t('adm.keysRemoved'))
  async function revealNow(name: string) {
    setBusy(true)
    setNote(null)
    setCopied(false)
    try {
      const r = await backend.adminRevealKey(name)
      setRevealed({ name: r.name, value: r.value, left: REVEAL_SECONDS })
    } catch (e) {
      setRevealed(null)
      setNote({ ok: false, text: problem(e) })
    } finally {
      setBusy(false)
      setConfirm(null)
    }
  }
  async function copyRevealed() {
    try {
      await navigator.clipboard.writeText(revealed?.value ?? '')
      setCopied(true)
    } catch {
      setCopied(false) // the browser refused: the value is still there to select
    }
  }
  async function redeployNow() {
    setBusy(true)
    setNote(null)
    try {
      const r = await backend.adminRedeploy()
      setNote({ ok: r.deploy === 'started' || r.deploy === 'cooldown', text: t(REDEPLOY[r.deploy]) })
    } catch (e) {
      setNote({ ok: false, text: problem(e) })
    } finally {
      setBusy(false)
      setConfirm(null)
    }
  }

  return (
    <div data-admin-keys style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {!keys.enabled && <p role="status" data-keys-off style={{ margin: 0, color: 'var(--color-danger)' }}>{t('adm.keysOff')}</p>}
      {keys.enabled && !keys.redeploy && <p role="status" className="card-meta" style={{ margin: 0 }}>{t('adm.keysNoHook')}</p>}
      {Object.entries(groups).map(([group, items]) => (
        <section key={group} className="card" style={{ padding: 16, gap: 12 }} aria-label={group === 'Added' ? t('adm.groupAdded') : group}>
          <h2 style={{ margin: 0, fontSize: 16 }}>{group === 'Added' ? t('adm.groupAdded') : group}</h2>
          {items.map((k) => (
            <div key={k.name} data-key={k.name} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 8, alignItems: 'end' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 500 }}>{k.label}</div>
                <div className="card-meta" style={{ overflowWrap: 'anywhere' }}><code>{k.name}</code></div>
                <div className="card-meta" data-key-state>
                  {t(SOURCE[k.source])}{k.set && k.last4 ? ` · ••••${k.last4}` : ''}{k.updated_at ? ` · ${new Date(k.updated_at).toLocaleString(locale)}` : ''}
                </div>
                {k.ignored && <div data-key-ignored style={{ fontSize: 13, color: 'var(--color-danger)' }}>{t('adm.keyIgnored')}</div>}
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  className="input" style={{ flex: 1, minWidth: 0 }} type={shown[k.name] ? 'text' : 'password'} autoComplete="new-password" autoCapitalize="off" autoCorrect="off" spellCheck={false} maxLength={2000}
                  disabled={!keys.enabled || busy} value={draft[k.name] ?? ''} placeholder={t('adm.keyPlaceholder')} aria-label={`${k.label}: ${t('adm.keyNew')}`}
                  onChange={(e) => setDraft((d) => ({ ...d, [k.name]: e.target.value }))}
                />
                <button type="button" className="btn btn-ghost" data-key-eye aria-pressed={!!shown[k.name]} disabled={!keys.enabled} title={t(shown[k.name] ? 'adm.keyHide' : 'adm.keyShow')} aria-label={`${t(shown[k.name] ? 'adm.keyHide' : 'adm.keyShow')}: ${k.label}`} onClick={() => setShown((v) => ({ ...v, [k.name]: !v[k.name] }))}><i className={`ph ${shown[k.name] ? 'ph-eye-slash' : 'ph-eye'}`} /></button>
                {k.set && k.revealable && <button type="button" className="btn btn-ghost" data-key-reveal disabled={busy} title={t('adm.revealKey')} aria-label={`${t('adm.revealKey')}: ${k.label}`} onClick={() => setConfirm({ kind: 'reveal', name: k.name })}><i className="ph ph-lock-key-open" /></button>}
                {k.source === 'admin' && <button type="button" className="btn btn-ghost" data-key-clear disabled={busy} title={t('adm.keyClear')} aria-label={`${t('adm.keyClear')}: ${k.label}`} onClick={() => setConfirm({ kind: 'clear', name: k.name })}><i className="ph ph-trash" /></button>}
              </div>
              {revealed?.name === k.name && (
                <div data-revealed style={{ gridColumn: '1 / -1', display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                  <input className="input" data-revealed-value readOnly value={revealed.value} aria-label={`${k.label}: ${t('adm.revealKey')}`} style={{ flex: '1 1 240px', minWidth: 0, fontFamily: 'monospace' }} onFocus={(e) => e.currentTarget.select()} />
                  <button type="button" className="btn btn-secondary" data-revealed-copy onClick={copyRevealed}>{copied ? t('adm.revealCopied') : t('adm.revealCopy')}</button>
                  <button type="button" className="btn btn-ghost" data-revealed-hide onClick={() => setRevealed(null)}>{t('adm.revealHide')}</button>
                  <span className="card-meta" data-revealed-left role="timer">{t('adm.revealLeft', { s: revealed.left })}</span>
                </div>
              )}
            </div>
          ))}
        </section>
      ))}
      <section className="card" data-add-variable style={{ padding: 16, gap: 10 }} aria-label={t('adm.varTitle')}>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <h2 style={{ margin: 0, fontSize: 16 }}>{t('adm.varTitle')}</h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Segmented label={t('adm.varTitle')} value={varMode} onChange={switchMode} options={[{ value: 'rows', label: t('adm.varRows') }, { value: 'raw', label: t('adm.varRaw') }]} />
            <button type="button" className="btn btn-ghost" data-vars-eye aria-pressed={!varsHidden} disabled={!keys.enabled} title={t(varsHidden ? 'adm.varShowValues' : 'adm.varHideValues')} aria-label={t(varsHidden ? 'adm.varShowValues' : 'adm.varHideValues')} onClick={() => setVarsHidden((v) => !v)}><i className={`ph ${varsHidden ? 'ph-eye' : 'ph-eye-slash'}`} /></button>
          </div>
        </div>
        {varMode === 'rows' ? (
          <div data-var-rows style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {vars.map((r) => {
              const bad = (r.name !== '' || r.value.trim() !== '') && rowProblem(r)
              return (
                <div key={r.id} data-var-row style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 8 }}>
                  <input
                    className="input" data-new-name style={{ minWidth: 0, fontFamily: 'monospace' }} value={r.name} maxLength={64} spellCheck={false} autoComplete="off" autoCapitalize="characters"
                    disabled={!keys.enabled || busy} placeholder={t('adm.varNamePh')} aria-label={t('adm.varName')} aria-invalid={bad === 'name'}
                    onChange={(e) => setRow(r.id, { name: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') })} onPaste={(e) => pasteIntoRow(r.id, e)}
                  />
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <input
                      className="input" data-new-value style={{ flex: 1, minWidth: 0, fontFamily: 'monospace' }} type={varsHidden ? 'password' : 'text'} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} maxLength={2000}
                      disabled={!keys.enabled || busy} value={r.value} placeholder={t('adm.varValue')} aria-label={`${r.name || t('adm.varName')}: ${t('adm.varValue')}`} aria-invalid={bad === 'empty'}
                      onChange={(e) => setRow(r.id, { value: e.target.value })}
                    />
                    <button type="button" className="btn btn-ghost" data-var-remove disabled={busy} title={t('adm.varRemove')} aria-label={`${t('adm.varRemove')}: ${r.name}`} onClick={() => removeRow(r.id)}><i className="ph ph-x" /></button>
                  </div>
                  {repeated.has(r.name) && <p className="card-meta" style={{ margin: 0, gridColumn: '1 / -1' }}>{t('adm.varTwice')}</p>}
                </div>
              )
            })}
            <div>
              <button type="button" className="btn btn-secondary" data-var-add disabled={!keys.enabled || busy || vars.length >= MOST_AT_ONCE} onClick={() => setVars((rows) => [...rows, emptyRow()])}><i className="ph ph-plus" /> {t('adm.varAdd')}</button>
            </div>
            <p className="card-meta" style={{ margin: 0 }}>{t('adm.varPasteTip')}</p>
            {rowProblems > 0 && <p role="alert" data-new-bad style={{ margin: 0, fontSize: 13, color: 'var(--color-danger)' }}>{t('adm.varRowProblems', { n: rowProblems })}</p>}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <textarea
              id="raw-variables" className="input" data-paste rows={8} spellCheck={false} autoComplete="off" autoCapitalize="off" autoCorrect="off" disabled={!keys.enabled || busy} aria-label={t('adm.varRaw')}
              value={raw} placeholder={'MY_KEY=value\nOTHER_KEY=value'} onChange={(e) => setRaw(e.target.value)}
              style={{ fontFamily: 'monospace', resize: 'vertical', borderRadius: 14, padding: '10px 14px', ...(varsHidden ? ({ WebkitTextSecurity: 'disc' } as object) : {}) }}
            />
            <p className="card-meta" style={{ margin: 0 }}>{t('adm.pasteHint')}</p>
            {parsed.entries.length > 0 && parsed.problems.length === 0 && (
              <div role="status" data-paste-ready style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                <span className="card-meta">{t('adm.pasteReady', { n: parsed.entries.length })}</span>
                {parsed.entries.map(([n]) => <code key={n} className="card-meta" style={{ padding: '2px 6px', borderRadius: 6, border: '1px solid var(--color-border, currentColor)' }}>{n}</code>)}
              </div>
            )}
            {parsed.problems.length > 0 && <p role="alert" data-paste-bad style={{ margin: 0, fontSize: 13, color: 'var(--color-danger)' }}>{t('adm.pasteProblems', { n: parsed.problems.length, lines: parsed.problems.slice(0, 8).map((p) => p.line).join(', ') })}</p>}
          </div>
        )}
        {payload.length > MOST_AT_ONCE && <p role="alert" style={{ margin: 0, fontSize: 13, color: 'var(--color-danger)' }}>{t('adm.pasteTooMany')}</p>}
        <p className="card-meta" style={{ margin: 0 }}>{t('adm.varNote')}</p>
      </section>
      {note && <p role={note.ok ? 'status' : 'alert'} data-keys-note style={{ margin: 0, color: note.ok ? 'var(--color-accent-300)' : 'var(--color-danger)' }}>{note.text}</p>} {/* inside the app shell the colour ramps are flipped: 300 is the strong accent */}
      <div>
        <button type="button" className="btn btn-primary" data-keys-save disabled={!keys.enabled || busy || blocked || payload.length === 0} onClick={() => setConfirm({ kind: 'save' })}>{keys.redeploy ? t('adm.keysSave') : t('adm.keysSaveOnly')}</button>
        {payload.length === 0 && keys.enabled && <span className="card-meta" style={{ marginLeft: 12 }}>{t('adm.keysNothing')}</span>}
        <button type="button" className="btn btn-secondary" data-keys-redeploy disabled={!keys.redeploy || busy} title={keys.redeploy ? undefined : t('adm.keysNoHook')} style={{ marginLeft: 12 }} onClick={() => setConfirm({ kind: 'redeploy' })}>{t('adm.redeployNow')}</button>
      </div>
      {confirm && (() => {
        const dialog = confirm.kind === 'save'
          ? { title: t('adm.keysSave'), body: t(keys.redeploy ? 'adm.keysConfirm' : 'adm.keysConfirmNoDeploy', { n: payload.length }), label: t('adm.keysSaveOnly'), go: () => save() }
          : confirm.kind === 'redeploy'
            ? { title: t('adm.redeployNow'), body: t('adm.redeployConfirm'), label: t('adm.redeployNow'), go: () => redeployNow() }
            : confirm.kind === 'reveal'
              ? { title: t('adm.revealTitle'), body: t('adm.revealConfirm', { name: confirm.name, s: REVEAL_SECONDS }), label: t('adm.revealGo'), go: () => revealNow(confirm.name) }
              : { title: t('adm.keyClear'), body: t('adm.keysConfirmClear', { name: confirm.name }), label: t('adm.keyClear'), go: () => clear(confirm.name) }
        return (
          <Modal title={dialog.title} onClose={() => setConfirm(null)}>
            <p style={{ margin: 0 }}>{dialog.body}</p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-ghost" onClick={() => setConfirm(null)}>{t('adm.cancel')}</button>
              <button type="button" className="btn btn-primary" data-keys-confirm disabled={busy} onClick={dialog.go}>{dialog.label}</button>
            </div>
          </Modal>
        )
      })()}
    </div>
  )
}

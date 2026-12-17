import { useCallback, useEffect, useState } from 'react'
import type { Backend } from '../backend'
import { useI18n, type Key } from '../i18n'
import Segmented from '../ui/Segmented'
import type { AdminOrder, AdminOrderStatus } from '../types'

const STATUS: Record<AdminOrderStatus, Key> = { pending: 'adm.oPending', paid: 'adm.oPaid', cancelled: 'adm.oCancelled', expired: 'adm.oExpired' }
const FILTERS = ['all', 'paid', 'pending', 'cancelled', 'expired'] as const
const PROBLEM: Record<string, Key> = { payments_not_set_up: 'adm.errPayOff', payos_unreachable: 'adm.errPayos', payos_failed: 'adm.errPayos' }

/** The payments: who ordered what and whether it was paid. An order cannot be edited; "Check with PayOS" asks again and, when the money did
 *  arrive, gives the learner their days (once). */
export default function Orders({ backend }: { backend: Backend }) {
  const { t, locale } = useI18n()
  const [status, setStatus] = useState<AdminOrderStatus | 'all'>('all')
  const [query, setQuery] = useState('')
  const [q, setQ] = useState('') // what is searched for: the query after the typing stops
  const [rows, setRows] = useState<AdminOrder[]>([])
  const [total, setTotal] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState('') // the code of the order being checked
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  useEffect(() => {
    const id = window.setTimeout(() => setQ(query.trim()), 300)
    return () => window.clearTimeout(id)
  }, [query])
  const load = useCallback((offset: number) => backend.adminOrders(status, offset, q).then((p) => (setTotal(p.total), setRows((r) => (offset ? [...r, ...p.items] : p.items)), setFailed(false)), () => setFailed(true)), [backend, status, q])
  useEffect(() => { void load(0) }, [load])

  async function check(code: string) {
    setBusy(code)
    setNote(null)
    try {
      const { order, payos } = await backend.adminCheckOrder(code)
      setRows((r) => r.map((x) => (x.code === code ? order : x)))
      setNote({ ok: true, text: t('adm.oChecked', { code, payos, status: t(STATUS[order.status]) }) })
    } catch (err) {
      const m = String((err as Error).message ?? '')
      setNote({ ok: false, text: t(PROBLEM[Object.keys(PROBLEM).find((k) => m.includes(k)) ?? ''] ?? 'adm.failed') })
    } finally {
      setBusy('')
    }
  }

  if (failed) return <p role="alert" style={{ color: 'var(--color-danger)' }}>{t('adm.failed')}</p>
  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' }) : '—')
  return (
    <div data-admin-orders style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <Segmented label={t('adm.tabOrders')} value={status} onChange={setStatus} options={FILTERS.map((s) => ({ value: s, label: t(s === 'all' ? 'adm.all' : STATUS[s]) }))} />
      <input data-order-search className="input" type="search" value={query} placeholder={t('adm.oSearch')} aria-label={t('adm.oSearch')} onChange={(e) => setQuery(e.target.value)} style={{ maxWidth: 360 }} />
      {total === null ? <p className="card-meta">{t('common.loading')}</p> : <div className="card-meta">{t('adm.oTotal', { n: total })}</div>}
      {note && <div role={note.ok ? 'status' : 'alert'} data-order-note={note.ok ? 'ok' : 'error'} style={{ fontSize: 13, color: note.ok ? 'var(--color-accent-300)' : 'var(--color-danger)' }}>{note.text}</div>}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ textAlign: 'left', color: 'var(--color-neutral-400)' }}>
              {(['adm.oCode', 'adm.cName', 'adm.cEmail', 'adm.oAmount', 'adm.oStatus', 'adm.oCreated', 'adm.oPaidAt'] as Key[]).map((k) => <th key={k} style={{ padding: '6px 8px', fontWeight: 500 }}>{t(k)}</th>)}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((o) => (
              <tr key={o.code} data-order-row={o.code} data-status={o.status} style={{ borderTop: '1px solid var(--color-divider)' }}>
                <td style={{ padding: '8px' }}>{o.code}</td>
                <td style={{ padding: '8px' }}>{o.person.kind === 'deleted' ? t('adm.kindDeleted') : o.person.name || t('adm.anon')}</td>
                <td style={{ padding: '8px', overflowWrap: 'anywhere' }}>{o.person.email || '—'}</td>
                <td style={{ padding: '8px', whiteSpace: 'nowrap' }}>{o.amount.toLocaleString('vi-VN')} đ</td>
                <td style={{ padding: '8px' }}><span className={`tag ${o.status === 'paid' ? 'tag-accent' : 'tag-neutral'}`}>{t(STATUS[o.status])}</span></td>
                <td style={{ padding: '8px' }}>{when(o.created_at)}</td>
                <td style={{ padding: '8px' }}>{when(o.paid_at)}</td>
                <td style={{ padding: '8px', textAlign: 'right' }}>{o.status !== 'paid' && <button type="button" className="btn btn-secondary" data-order-check disabled={busy !== ''} onClick={() => check(o.code)}>{t('adm.oCheck')}</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {total !== null && rows.length < total && <button type="button" className="btn btn-secondary" onClick={() => load(rows.length)} style={{ alignSelf: 'flex-start' }}>{t('adm.more')}</button>}
    </div>
  )
}

import { useEffect, useState } from 'react'
import type { Backend } from '../backend'
import { apiErrorCode } from '../vocab/wordForm'
import { Pending } from '../ui/Pending'
import { useLoad } from '../ui/hooks'
import { returnedOrder, vnd } from './billingUi'
import { useI18n, type Key } from '../i18n'
import type { BillingOrderState, BillingProduct } from '../types'

const A = 'var(--color-accent)'
const MUTED = 'var(--color-neutral-400)'

/** What the transfer says (PayOS shows it as the content of the payment): the learner can match a payment in the bank app with it. */
const transferNote = (code: number) => `Parlavo ${code}`

const RECHECK_MS = 4000
const RECHECKS = 5 // a webhook or the bank can be a few seconds behind the learner's tab

type Back = { kind: 'checking' } | { kind: 'state'; state: BillingOrderState }

export default function Billing({ backend }: { backend: Backend }) {
  const { t, lang } = useI18n()
  const info = useLoad(() => backend.billing())
  const [back, setBack] = useState<Back | null>(() => {
    const r = returnedOrder(window.location.search)
    return r ? { kind: 'checking' } : null
  })
  const [busy, setBusy] = useState<string | null>(null)
  const [problem, setProblem] = useState<Key | null>(null)

  // Back from PayOS: settle the order (the server asks PayOS), then show the new plan. A payment that is still pending is asked about again a few times.
  useEffect(() => {
    const r = returnedOrder(window.location.search)
    if (!r) return
    let live = true
    let tries = 0
    const check = (cancelled: boolean) =>
      backend.billingOrder(r.code, cancelled).then(
        (state) => {
          if (!live) return
          setBack({ kind: 'state', state })
          if (state.order.status === 'pending' && ++tries < RECHECKS) setTimeout(() => live && check(false), RECHECK_MS)
          else {
            window.history.replaceState(null, '', '/billing') // the order is settled: the address is just the page again
            info.reload()
          }
        },
        () => live && (setBack(null), window.history.replaceState(null, '', '/billing')),
      )
    check(r.cancelled)
    return () => {
      live = false
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function buy(p: BillingProduct) {
    setBusy(p.id)
    setProblem(null)
    try {
      const r = await backend.checkout(p.id)
      window.location.assign(r.checkout_url) // PayOS's page: it sends the learner back to /billing?order=...
    } catch (e) {
      const code = apiErrorCode(e) ?? ''
      const key = `bill.err.${code}` as Key
      setProblem(['account_required', 'payments_not_set_up', 'rate_limited', 'too_many_pending'].includes(code) ? key : 'bill.err.generic')
      setBusy(null)
    }
  }

  if (!info.data) return <Pending error={info.error} reload={info.reload} />
  const b = info.data
  const loc = lang === 'vi' ? 'vi-VN' : 'en-GB'
  const when = (d: string) => new Date(/(Z|[+-]\d\d:?\d\d)$/i.test(d) ? d : `${d}Z`) // a time the server gave without a zone is UTC
  const date = (d: string) => when(d).toLocaleDateString(loc)
  const dateTime = (d: string) => when(d).toLocaleString(loc, { dateStyle: 'short', timeStyle: 'medium' })
  const plan = b.products[0]
  const canPay = b.enabled && b.account
  const status = back?.kind === 'state' ? back.state.order.status : null

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }} data-billing>
      <div>
        <h6 style={{ color: A, margin: '0 0 8px' }}>{t('bill.kicker')}</h6>
        <h1 style={{ margin: 0 }}>{t('bill.title')}</h1>
        <p style={{ color: MUTED, marginTop: 6 }}>{t('bill.sub')}</p>
      </div>

      {back && (
        <div className="card elev-sm" role="status" data-billing-result style={{ padding: 16, gap: 8 }}>
          {back.kind === 'checking' && <span>{t('bill.checking')}</span>}
          {status === 'paid' && back.kind === 'state' && (
            <>
              <strong style={{ color: A }}>{t('bill.paid')}</strong>
              <span style={{ color: MUTED }} data-paid-ref>{t('bill.ref')}: <b>{transferNote(back.state.order.code)}</b>{back.state.order.paid_at ? ` · ${dateTime(back.state.order.paid_at)}` : ''}</span>
            </>
          )}
          {status === 'cancelled' && <span>{t('bill.cancelled')}</span>}
          {status === 'expired' && <span>{t('bill.expired')}</span>}
          {status === 'pending' && (
            <>
              <span>{t('bill.pending')}</span>
              <div><button type="button" className="btn btn-secondary btn-sm" onClick={() => window.location.reload()}>{t('bill.recheck')}</button></div>
            </>
          )}
        </div>
      )}

      {!b.enabled && <p style={{ color: MUTED, margin: 0 }}>{t('bill.off')}</p>}
      {b.enabled && !b.account && <p style={{ color: MUTED, margin: 0 }} data-billing-guest>{t('bill.needAccount')}</p>}
      {problem && <p role="alert" style={{ color: 'var(--color-danger)', margin: 0 }}>{t(problem)}</p>}

      <div className="card elev-sm" style={{ padding: 16, gap: 4, maxWidth: 480 }}>
        <div className="card-kicker">Premium</div>
        <div style={{ fontWeight: 600, marginTop: 8 }}>{b.premium && b.premium_until ? t('bill.premiumOn', { date: date(b.premium_until) }) : t('bill.premiumOff')}</div>
      </div>

      {b.limits && (
        <div className="card elev-sm" style={{ padding: 16, gap: 6, maxWidth: 480 }} data-free-use>
          <div className="card-kicker">{t('bill.freeToday')}</div>
          <div>{t('bill.use.speak', { used: Math.floor(b.limits.speak.used / 60), limit: Math.floor(b.limits.speak.limit / 60) })}</div>
          <div>{t('bill.use.pron', { used: b.limits.pron.used, limit: b.limits.pron.limit })}</div>
          <div>{t('bill.use.assistant', { used: b.limits.assistant.used, limit: b.limits.assistant.limit })}</div>
        </div>
      )}

      {plan && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="card elev-sm" style={{ padding: 16, gap: 8, maxWidth: 480 }} data-product={plan.id}>
            <div style={{ fontSize: 20, fontWeight: 700 }}>{t('bill.planName')}</div>
            <div style={{ fontSize: 18 }}>{vnd(plan.amount)}</div>
            <p style={{ color: MUTED, margin: 0 }}>{t('bill.planText')}</p>
            <button type="button" className="btn btn-primary" disabled={!canPay || busy !== null} onClick={() => buy(plan)}>{busy === plan.id ? t('bill.paying') : b.premium ? t('bill.extend') : t('bill.subscribe')}</button>
          </div>
        </section>
      )}

      <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <h3 style={{ margin: 0 }}>{t('bill.history')}</h3>
        {b.orders.length === 0 && <p style={{ color: MUTED, margin: 0 }}>{t('bill.noHistory')}</p>}
        {b.orders.length > 0 && (
          <table data-payments>
            <thead>
              <tr style={{ color: MUTED, textAlign: 'left' }}>
                <th>{t('bill.col.what')}</th>
                <th>{t('bill.col.amount')}</th>
                <th>{t('bill.col.ref')}</th>
                <th>{t('bill.col.time')}</th>
              </tr>
            </thead>
            <tbody>
              {b.orders.map((o) => (
                <tr key={o.code}>
                  <td>{t('bill.days', { n: o.premium_days })}</td>
                  <td>{vnd(o.amount)}</td>
                  <td data-order-ref style={{ fontVariantNumeric: 'tabular-nums' }}>{transferNote(o.code)}</td>
                  <td style={{ color: MUTED }}>{o.paid_at ? dateTime(o.paid_at) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}

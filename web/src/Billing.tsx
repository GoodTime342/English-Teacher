import { useEffect, useState } from 'react'
import type { Backend } from './backend'
import { apiErrorCode } from './wordForm'
import { Pending, useLoad } from './hooks'
import { returnedOrder, vnd } from './billingUi'
import { useI18n, type Key } from './i18n'
import type { BillingOrderState, BillingProduct } from './types'

const A = 'var(--color-accent)'
const MUTED = 'var(--color-neutral-400)'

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

  // Back from PayOS: settle the order (the server asks PayOS), then show the new balance. A payment that is still pending is asked about again a few times.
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
  const date = (d: string) => new Date(d).toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-GB')
  const packs = b.products.filter((p) => p.kind === 'credits')
  const plan = b.products.find((p) => p.kind === 'premium')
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
          {status === 'paid' && <strong style={{ color: A }}>{t('bill.paid')}</strong>}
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

      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        <div className="card elev-sm" style={{ padding: 16, minWidth: 200, gap: 4 }}>
          <div className="card-kicker">{t('bill.balance')}</div>
          <div style={{ fontSize: 32, fontWeight: 700 }} data-credits>{b.credits}</div>
        </div>
        <div className="card elev-sm" style={{ padding: 16, minWidth: 200, gap: 4 }}>
          <div className="card-kicker">Premium</div>
          <div style={{ fontWeight: 600, marginTop: 8 }}>{b.premium && b.premium_until ? t('bill.premiumOn', { date: date(b.premium_until) }) : t('bill.premiumOff')}</div>
        </div>
      </div>

      <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h3 style={{ margin: 0 }}>{t('bill.packs')}</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
          {packs.map((p) => (
            <div key={p.id} className="card elev-sm" style={{ padding: 16, gap: 8 }} data-product={p.id}>
              <div style={{ fontSize: 20, fontWeight: 700 }}>{t('bill.packCredits', { n: p.credits })}</div>
              <div style={{ fontSize: 18 }}>{vnd(p.amount)}</div>
              <div style={{ color: MUTED, fontSize: 12 }}>{t('bill.packPer', { price: vnd(p.amount / p.credits) })}</div>
              <button type="button" className="btn btn-primary" disabled={!canPay || busy !== null} onClick={() => buy(p)}>{busy === p.id ? t('bill.paying') : t('bill.buy')}</button>
            </div>
          ))}
        </div>
      </section>

      {plan && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h3 style={{ margin: 0 }}>{t('bill.plan')}</h3>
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
          <table>
            <tbody>
              {b.orders.map((o) => (
                <tr key={o.code}>
                  <td>{o.credits ? t('bill.credits', { n: o.credits }) : t('bill.days', { n: o.premium_days })}</td>
                  <td>{vnd(o.amount)}</td>
                  <td style={{ color: MUTED }}>{o.paid_at ? date(o.paid_at) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}

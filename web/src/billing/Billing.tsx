import { useEffect, useState } from 'react'
import type { Backend } from '../backend'
import { apiErrorCode } from '../vocab/wordForm'
import { Pending } from '../ui/Pending'
import FeatureHeading from '../ui/FeatureHeading'
import { useLoad } from '../ui/hooks'
import { returnedOrder, vnd } from './billingUi'
import UsageBars from './UsageBars'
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
      <FeatureHeading icon="crown" tone="mint">
        <div className="kicker">{t('bill.kicker')}</div>
        <h1>{t('bill.title')}</h1>
        <p>{t('bill.sub')}</p>
      </FeatureHeading>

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

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'flex-start' }}>
        <section className="card elev-sm" style={{ flex: '1 1 340px', padding: 24, gap: 14 }} aria-label={t('bill.freeToday')}>
          <div className="section-head">
            <h3>{b.limits ? t('bill.freeToday') : 'Premium'}</h3>
            {b.premium && <span className="tag tag-ok"><i className="ph-fill ph-crown" />Premium</span>}
          </div>
          <div style={{ fontWeight: 600 }} data-billing-state>{b.admin ? t('bill.adminPremium') : b.premium && b.premium_until ? t('bill.premiumOn', { date: date(b.premium_until) }) : t('bill.premiumOff')}</div>
          {b.limits && <UsageBars limits={b.limits} />}
        </section>

        {!b.admin && <section className="plan-card" data-product={plan?.id} aria-label={t('bill.planName')}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <b style={{ fontSize: 20 }}>{t('bill.planName')}</b>
              <span className="plan-badge">{t('bill.noRenew')}</span>
            </div>
            {plan && <div style={{ fontFamily: 'var(--font-heading)', fontSize: 44, lineHeight: 1.05 }}>{vnd(plan.amount)}</div>}
            <ul className="plan-perks">
              {(['bill.perk1', 'bill.perk2', 'bill.perk3'] as const).map((k) => <li key={k}><i className="ph ph-check" />{t(k)}</li>)}
            </ul>
            <button type="button" className="btn btn-lg plan-btn" disabled={!plan || !canPay || busy !== null} onClick={() => plan && buy(plan)}>{plan && busy === plan.id ? t('bill.paying') : b.premium ? t('bill.extend') : t('bill.subscribe')}</button>
            <span style={{ fontSize: 13, opacity: 0.8 }}>{t('bill.planText')}</span>
          </section>}
      </div>

      <section className="card elev-sm" style={{ padding: 24, gap: 8 }}>
        <h3 style={{ margin: '0 0 6px', font: '700 17px var(--font-body)' }}>{t('bill.history')}</h3>
        {b.orders.length === 0 && <p className="card-meta" style={{ margin: 0 }}>{t('bill.noHistory')}</p>}
        {b.orders.length > 0 && (
          <div style={{ overflowX: 'auto' }}>
          <table data-payments className="table">
            <thead>
              <tr>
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
                  <td data-order-ref style={{ fontVariantNumeric: 'tabular-nums', fontFamily: 'ui-monospace, monospace' }}>{transferNote(o.code)}</td>
                  <td style={{ color: MUTED }}>{o.paid_at ? dateTime(o.paid_at) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </section>
    </div>
  )
}

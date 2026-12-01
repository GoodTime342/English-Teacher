import type { Backend } from '../backend'
import { useI18n } from '../i18n'
import { useLoad } from '../ui/hooks'
import UsageBars from './UsageBars'

/** The plan in the profile pop-up: Premium until when, or what is left of today's free use, with a way to the Premium page. */
export default function PlanUsage({ backend, onPremium }: { backend: Backend; onPremium: () => void }) {
  const { t, lang } = useI18n()
  const info = useLoad(() => backend.billing())
  const b = info.data
  if (!b) return null // the plan is extra here: the profile does not wait for it, and a failure leaves it out
  const until = b.premium_until && new Date(/(Z|[+-]\d\d:?\d\d)$/i.test(b.premium_until) ? b.premium_until : `${b.premium_until}Z`).toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-GB')
  return (
    <div data-plan-usage style={{ borderTop: '1px solid var(--color-divider)', paddingTop: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 15, fontWeight: 500 }}>
          <i className="ph ph-crown" style={{ color: 'var(--color-accent)', marginRight: 6 }} />
          {b.premium && until ? t('bill.premiumOn', { date: until }) : t('bill.freeToday')}
        </div>
        <button type="button" className="btn btn-secondary btn-sm" data-plan-open onClick={onPremium}>{t(b.premium ? 'bill.extend' : 'bill.limit.cta')}</button>
      </div>
      {b.limits && <UsageBars limits={b.limits} />}
    </div>
  )
}

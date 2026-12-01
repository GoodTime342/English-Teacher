import { useI18n, type Key } from '../i18n'
import type { BillingInfo } from '../types'

type Limits = NonNullable<BillingInfo['limits']>

const ROWS: { id: keyof Limits; label: Key; minutes?: boolean }[] = [
  { id: 'speak', label: 'bill.use.speak', minutes: true },
  { id: 'pron', label: 'bill.use.pron' },
  { id: 'assistant', label: 'bill.use.assistant' },
  { id: 'newword', label: 'bill.use.newword' },
]

/** Today's use of the free plan against its limits: a line and a bar for speaking time, pronunciation tries and assistant messages. */
export default function UsageBars({ limits, compact = false }: { limits: Limits; compact?: boolean }) {
  const { t } = useI18n()
  return (
    <div data-free-use style={compact ? { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '8px 16px' } : { display: 'flex', flexDirection: 'column', gap: 10 }}>
      {ROWS.map((row) => {
        const use = limits[row.id] as Limits[keyof Limits] | undefined
        if (!use) return null // a server that does not count this yet (an older one during a deploy): leave the line out, never break the page
        const { used, limit } = use
        const full = used >= limit
        const show = (n: number) => (row.minutes ? Math.floor(n / 60) : n)
        return (
          <div key={row.id} data-use={row.id}>
            <div style={{ fontSize: compact ? 12 : 13, color: full ? 'var(--color-danger)' : undefined }}>{t(row.label, { used: show(used), limit: show(limit) })}</div>
            <div role="progressbar" aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.min(used, limit)} style={{ height: compact ? 4 : 6, borderRadius: 3, background: 'var(--color-divider)', marginTop: 4, overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${Math.min(100, (used / limit) * 100)}%`, background: full ? 'var(--color-danger)' : 'var(--color-accent)' }} />
            </div>
          </div>
        )
      })}
    </div>
  )
}

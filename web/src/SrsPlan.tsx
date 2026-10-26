import type { Backend } from './backend'
import { useLoad, Pending } from './hooks'
import { useI18n, type Key } from './i18n'
import { waitParts } from './srs'

/** The colour of each memory level in the chart: red for the weakest to blue for the deepest. */
const COLORS = ['#e5604d', '#ee8a3d', '#e6b422', '#8bc34a', '#2e9e5b', '#4a56e2']

/** The wait of a level as words ("2 hours", "1 day"). */
export function useWait() {
  const { t } = useI18n()
  return (minutes: number) => {
    const w = waitParts(minutes)
    return t(`srs.${w.unit}` as Key, { n: w.n })
  }
}

/** The review plan: where the words are in the six memory levels, what comes due in the next days, and how the schedule works. */
export default function SrsPlan({ backend, onReview }: { backend: Backend; onReview: () => void }) {
  const { t, locale } = useI18n()
  const wait = useWait()
  const s = useLoad(() => backend.vocabSchedule())
  if (!s.data) return <Pending error={s.error} reload={s.reload} />
  const d = s.data
  const maxLevel = Math.max(1, ...d.levels.map((l) => l.count))
  const maxDay = Math.max(1, ...d.forecast.map((f) => f.count))
  const day = (iso: string, i: number) => (i === 0 ? t('srs.today') : i === 1 ? t('srs.tomorrow') : new Date(iso + 'T12:00:00').toLocaleDateString(locale, { weekday: 'short' }))
  const next = d.next_due_at ? Math.max(1, Math.round((new Date(d.next_due_at).getTime() - Date.now()) / 60000)) : null

  return (
    <div data-srs-plan style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ fontSize: 13, color: 'var(--color-neutral-400)', maxWidth: 640 }}>{t('srs.intro')}</div>
      <div className="card elev-sm" data-srs-stats style={{ padding: 20, gap: 14 }}>
        <div style={{ fontSize: 18, fontWeight: 500 }}>{t('srs.stats')}</div>
        <div>
          <div className="card-meta">{t('srs.learnedTotal')}</div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}><span data-srs-learned-total style={{ fontSize: 40, fontWeight: 600, letterSpacing: '-.02em' }}>{d.total - d.new}</span><span className="card-meta" style={{ fontSize: 18 }}>/{d.total}</span></div>
        </div>
        <div data-srs-chart role="img" aria-label={t('srs.levels')} style={{ display: 'grid', gridTemplateColumns: 'repeat(6, minmax(0, 1fr))', gap: 10, alignItems: 'end', height: 190, borderBottom: '1px solid var(--color-divider)', backgroundImage: 'repeating-linear-gradient(to top, transparent 0, transparent 62px, var(--color-divider) 62px, var(--color-divider) 63px)' }}>
          {d.levels.map((l) => (
            <div key={l.level} data-srs-level={l.level} title={`${t(`srs.l${l.level}` as Key)}: ${t(`srs.d${l.level}` as Key)}`} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', gap: 4, height: '100%' }}>
              <b data-srs-count style={{ fontSize: 13 }}>{l.count}</b>
              <div data-srs-bar style={{ width: '100%', maxWidth: 52, height: l.count ? Math.max(6, (l.count / maxLevel) * 140) : 4, borderRadius: 8, background: COLORS[l.level - 1], opacity: l.count ? 1 : 0.55 }} />
            </div>
          ))}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, minmax(0, 1fr))', gap: 10, marginTop: -6 }}>
          {d.levels.map((l) => <span key={l.level} data-srs-label={l.level} className="card-meta" style={{ textAlign: 'center', fontSize: 11 }}>{l.level === 6 ? t('srs.l6') : t('srs.lvShort', { n: l.level })}</span>)}
        </div>
      </div>

      <div className="card elev-sm" data-srs-due style={{ padding: 20, gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}><span data-srs-due-count style={{ fontSize: 40, fontWeight: 600, letterSpacing: '-.02em', color: 'var(--color-accent)' }}>{d.due_now}</span><span className="card-meta" style={{ fontSize: 16 }}>{t('srs.words')}</span></div>
        <div style={{ fontSize: 16 }}>{t('srs.dueTitle')}</div>
        {d.due_now > 0 ? <button className="btn btn-primary" data-srs-start onClick={onReview} style={{ width: '100%', justifyContent: 'center' }}><i className="ph ph-cards" />{t('srs.start', { n: d.due_now })}</button> : <span className="card-meta" data-srs-nothing>{next !== null ? t('srs.nextIn', { when: wait(next) }) : t('srs.nothingDue')}</span>}
        <div className="card-meta" data-srs-new>{t('srs.newCount', { n: d.new })}</div>
      </div>

      <div className="card elev-sm" data-srs-levels style={{ padding: 16, gap: 10 }}>
        <div style={{ fontSize: 15, fontWeight: 500 }}>{t('srs.levels')}</div>
        {d.levels.map((l) => (
          <div key={l.level} data-srs-row={l.level} style={{ display: 'grid', gridTemplateColumns: '14px minmax(120px, 1fr) minmax(90px, auto)', gap: 12, alignItems: 'center' }}>
            <span style={{ width: 12, height: 12, borderRadius: '50%', background: COLORS[l.level - 1] }} />
            <div>
              <div style={{ fontSize: 14, fontWeight: 500 }}>{t('srs.lvLong', { n: l.level, name: t(`srs.l${l.level}` as Key) })}</div>
              <div className="card-meta" style={{ lineHeight: 1.35 }}>{t(`srs.d${l.level}` as Key)}</div>
            </div>
            <span className="card-meta" style={{ textAlign: 'right' }}>{t('srs.reviewAfter', { when: wait(l.wait_hours * 60) })}</span>
          </div>
        ))}
        <div className="card-meta" style={{ lineHeight: 1.4 }}>{t('srs.rules')}</div>
      </div>

      <div className="card elev-sm" data-srs-forecast style={{ padding: 16, gap: 10 }}>
        <div style={{ fontSize: 15, fontWeight: 500 }}>{t('srs.forecast')}</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 8, alignItems: 'end' }}>
          {d.forecast.map((f, i) => (
            <div key={f.date} data-srs-day={f.date} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
              <b style={{ fontSize: 13 }}>{f.count}</b>
              <div style={{ width: '100%', maxWidth: 36, height: Math.max(4, (f.count / maxDay) * 64), borderRadius: 6, background: f.count ? 'var(--color-accent)' : 'var(--color-neutral-800)' }} />
              <span className="card-meta" style={{ fontSize: 11 }}>{day(f.date, i)}</span>
            </div>
          ))}
        </div>
        <div className="card-meta">{t('srs.forecastNote')}</div>
      </div>
    </div>
  )
}

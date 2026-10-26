import type { Backend } from './backend'
import { useLoad, Pending } from './hooks'
import { useI18n, type Key } from './i18n'
import { waitParts } from './srs'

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
  const tile = (key: string, n: number, label: string) => (
    <div key={key} data-srs-tile={key} style={{ minWidth: 90 }}><div style={{ fontSize: 28, fontWeight: 500 }}>{n}</div><div className="card-meta">{label}</div></div>
  )

  return (
    <div data-srs-plan style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ fontSize: 13, color: 'var(--color-neutral-400)', maxWidth: 640 }}>{t('srs.intro')}</div>
      <div className="card elev-sm" style={{ padding: 16, flexDirection: 'row', gap: 24, flexWrap: 'wrap', alignItems: 'center' }}>
        {tile('due', d.due_now, t('srs.dueNow'))}
        {tile('new', d.new, t('srs.new'))}
        {tile('learned', d.learned, t('srs.learned'))}
        {tile('total', d.total, t('srs.total'))}
        <div style={{ marginLeft: 'auto', display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
          {d.due_now > 0 ? <button className="btn btn-primary" data-srs-start onClick={onReview}><i className="ph ph-cards" />{t('srs.start', { n: d.due_now })}</button> : <span className="card-meta" data-srs-nothing>{next !== null ? t('srs.nextIn', { when: next < 1440 ? wait(next) : wait(next) }) : t('srs.nothingDue')}</span>}
        </div>
      </div>

      <div className="card elev-sm" data-srs-levels style={{ padding: 16, gap: 12 }}>
        <div style={{ fontSize: 15, fontWeight: 500 }}>{t('srs.levels')}</div>
        {d.levels.map((l) => (
          <div key={l.level} data-srs-level={l.level} style={{ display: 'grid', gridTemplateColumns: '28px minmax(120px, 1fr) minmax(90px, 1.2fr) 36px', gap: 10, alignItems: 'center' }}>
            <span className="tag tag-neutral" style={{ justifySelf: 'start' }}>{l.level}</span>
            <div>
              <div style={{ fontSize: 14, fontWeight: 500 }}>{t(`srs.l${l.level}` as Key)}</div>
              <div className="card-meta" style={{ lineHeight: 1.35 }}>{t(`srs.d${l.level}` as Key)}</div>
            </div>
            <div>
              <div style={{ height: 8, borderRadius: 4, background: 'var(--color-neutral-800)', overflow: 'hidden' }}><div data-srs-bar style={{ width: `${(l.count / maxLevel) * 100}%`, height: '100%', background: 'var(--color-accent)' }} /></div>
              <div className="card-meta" style={{ marginTop: 4 }}>{t('srs.reviewAfter', { when: wait(l.wait_hours * 60) })}</div>
            </div>
            <b data-srs-count style={{ textAlign: 'right' }}>{l.count}</b>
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

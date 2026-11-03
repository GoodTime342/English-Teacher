import { dayLevel, layoutCalendar } from './calendarLayout'
import { useI18n, type Key } from './i18n'
import { XpBar } from './Arena'
import type { Achievements } from './types'

const ICONS: Record<string, string> = {
  first_session: 'ph-star',
  sessions_10: 'ph-medal',
  sessions_25: 'ph-trophy',
  streak_3: 'ph-fire',
  streak_7: 'ph-fire',
  streak_30: 'ph-lightning',
  minutes_30: 'ph-clock',
  minutes_120: 'ph-hourglass',
  words_10: 'ph-cards',
  words_50: 'ph-books',
  high_score: 'ph-target',
  duel_first_win: 'ph-sword',
  duel_streak_5: 'ph-flame',
  friends_5: 'ph-users-three',
  duel_perfect: 'ph-crosshair',
}

/** Translated badge text. A badge the app has no text for yet shows its id rather than a raw key. */
export function useBadgeText() {
  const { t } = useI18n()
  return (id: string, part: 'name' | 'desc') => {
    const key = `badge.${id}.${part}` as Key
    const text = t(key)
    return text === key ? id.replace(/_/g, ' ') : text
  }
}

/** Streaks, XP and a calendar of the last 12 weeks (weeks run Monday to Sunday, newest on the right). */
export function StreakCard({ a }: { a: Achievements }) {
  const { t, locale } = useI18n()
  const days = (n: number) => t(n === 1 ? 'ach.day' : 'ach.days', { n })
  const fmt = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short' })
  const { cells, columns } = layoutCalendar(a.calendar)
  const today = a.calendar[a.calendar.length - 1].date

  const stat = (label: string, value: string, icon?: string, hint?: string) => (
    <div title={hint}>
      <div style={{ fontSize: 24, fontWeight: 500, display: 'flex', alignItems: 'center', gap: 6 }}>
        {icon && <i className={`ph ${icon}`} style={{ color: 'var(--color-accent)', fontSize: 22 }} />}
        {value}
      </div>
      <div className="card-meta">{label}</div>
    </div>
  )

  return (
    <div className="card elev-sm" style={{ padding: 18, gap: 16 }} data-streak-card>
      <div style={{ display: 'flex', gap: 28, flexWrap: 'wrap' }}>
        {stat(t('ach.streakNow'), days(a.streak.current), 'ph-fire')}
        {stat(t('ach.streakBest'), days(a.streak.longest))}
        {stat('XP', a.xp.toLocaleString(locale), 'ph-lightning', t('ach.xpHelp'))}
        {a.xp_level && <div style={{ flex: 1, minWidth: 200, alignSelf: 'center' }} title={t('ach.xpHelp')}><XpBar xp={a.xp_level} /></div>}
      </div>
      <div className="card-kicker">{t('ach.calendar')}</div>
      <div className="cal" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 24px))` }}>
        {cells.map((c, i) =>
          c ? (
            <span key={c.date} className={`cal-cell${c.date === today ? ' today' : ''}`} data-l={dayLevel(c.minutes)} data-date={c.date} title={t('ach.calTip', { date: fmt(c.date), minutes: c.minutes })} />
          ) : (
            <span key={`blank-${i}`} />
          ),
        )}
      </div>
      <div className="cal-legend">
        <span>{t('ach.less')}</span>
        {[0, 1, 2, 3, 4].map((l) => <span key={l} className="cal-cell" data-l={l} />)}
        <span>{t('ach.more')}</span>
      </div>
    </div>
  )
}

export function BadgeGrid({ a }: { a: Achievements }) {
  const { t, locale } = useI18n()
  const text = useBadgeText()
  const earned = a.badges.filter((b) => b.earned).length
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
        <h4 style={{ margin: 0 }}>{t('ach.badges')}</h4>
        <span className="card-meta">{t('ach.earned', { n: earned, total: a.badges.length })}</span>
      </div>
      <div className="badges">
        {a.badges.map((b) => (
          <div key={b.id} className={`badge${b.earned ? ' on' : ''}`} data-badge={b.id} data-earned={b.earned}>
            <div className="badge-icon"><i className={`ph ${b.earned ? ICONS[b.id] ?? 'ph-medal' : 'ph-lock-simple'}`} /></div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <b style={{ fontWeight: 600, fontSize: 14 }}>{text(b.id, 'name')}</b>
              <div style={{ fontSize: 12, color: 'var(--color-neutral-400)', lineHeight: 1.4 }}>{text(b.id, 'desc')}</div>
              {b.earned && b.earned_at ? (
                <div className="card-meta" style={{ marginTop: 6 }}>{t('ach.earnedOn', { date: new Date(b.earned_at).toLocaleDateString(locale, { day: 'numeric', month: 'short' }) })}</div>
              ) : (
                <div style={{ marginTop: 8 }}>
                  <div style={{ height: 4, borderRadius: 2, background: 'var(--color-neutral-800)' }}><div style={{ width: `${(b.progress / b.target) * 100}%`, height: '100%', borderRadius: 2, background: 'var(--color-accent)' }} /></div>
                  <div className="card-meta" style={{ marginTop: 4 }}>{b.progress}/{b.target}</div>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

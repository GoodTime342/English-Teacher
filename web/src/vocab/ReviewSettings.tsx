import { useI18n } from '../i18n'
import { DEFAULT_SETTINGS, LIMITS, NEW_LIMITS, type ReviewPrefs } from './reviewQueue'
import type { Settings } from '../types'

const A = 'var(--color-accent)'

/** How the learner likes to review: how many new and how many learned words at most in a session, and what a card shows and does. Kept on
 *  the account (the settings `rev_*`), so it follows them to every device. */
export default function ReviewSettings({ prefs, onSetting }: { prefs: ReviewPrefs; onSetting: (patch: Partial<Settings>) => void }) {
  const { t } = useI18n()
  const toggle = (on: boolean, key: keyof typeof DEFAULT_SETTINGS, label: string) => (
    <button className="togglerow" data-rs-toggle={key} onClick={() => onSetting({ [key]: !on })} aria-label={label} aria-pressed={on}>
      <span className="switch" style={{ background: on ? A : 'var(--color-neutral-700)' }}><span style={{ left: on ? 17 : 3 }} /></span>
    </button>
  )
  const pick = (value: number, options: readonly number[], key: 'rev_new_limit' | 'rev_limit', label: string) => (
    <select className="input" data-rs-select={key} aria-label={label} value={value} onChange={(e) => onSetting({ [key]: Number(e.target.value) })} style={{ width: 'auto', minWidth: 90 }}>
      {[...new Set([...options, value])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n}</option>)}
    </select>
  )
  const row = (title: string, right: React.ReactNode, sub?: string) => (
    <div key={title} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '12px 0', borderBottom: '1px solid var(--color-divider)' }}>
      <div><div style={{ fontSize: 15 }}>{title}</div>{sub && <div style={{ fontSize: 12, color: 'var(--color-neutral-400)' }}>{sub}</div>}</div>
      {right}
    </div>
  )
  const group = (title: string, sub: string | null, rows: React.ReactNode) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ fontSize: 12, fontWeight: 600, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--color-neutral-400)' }}>{title}</div>
      {sub && <div className="card-meta">{sub}</div>}
      <div className="card elev-sm" style={{ padding: '0 16px', gap: 0 }}>{rows}</div>
    </div>
  )
  return (
    <div data-review-settings style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 560 }}>
      {group(t('rs.new'), t('rs.newSub'), row(t('rs.max'), pick(prefs.newLimit, NEW_LIMITS, 'rev_new_limit', `${t('rs.new')}: ${t('rs.max')}`)))}
      {group(t('rs.learned'), t('rs.learnedSub'), row(t('rs.max'), pick(prefs.limit, LIMITS, 'rev_limit', `${t('rs.learned')}: ${t('rs.max')}`)))}
      {group(t('rs.general'), null, <>
        {row(t('rs.random'), toggle(prefs.random, 'rev_random', t('rs.random')), t('rs.randomSub'))}
        {row(t('rs.speak'), toggle(prefs.autoSpeak, 'rev_auto_speak', t('rs.speak')), t('rs.speakSub'))}
        {row(t('rs.image'), toggle(prefs.showImage, 'rev_show_image', t('rs.image')))}
        {row(t('rs.english'), toggle(prefs.showEnglish, 'rev_show_english', t('rs.english')))}
        {row(t('rs.example'), toggle(prefs.showExample, 'rev_show_example', t('rs.example')))}
      </>)}
      <div><button type="button" className="btn btn-secondary" data-rs-reset onClick={() => onSetting(DEFAULT_SETTINGS)}>{t('rs.reset')}</button></div>
    </div>
  )
}

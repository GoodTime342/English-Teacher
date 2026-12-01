import { useI18n, type Key } from '../i18n'
import { byLevel } from './reviewQueue'
import type { VocabWord } from '../types'

export type VocabView = 'home' | 'learn' | 'cards' | 'quiz' | 'list' | 'plan' | 'sets' | 'settings'

/** The Vocabulary page at a glance: how many words you know and how well, how many are due and a button to review them, and the way to
 *  everything else (your words, word sets, the quiz, the review plan, the review settings). */
export default function VocabHome({ words, due, session, waiting, learnSession, onReview, onOpen }: { words: VocabWord[]; due: number; session: number; waiting: number; learnSession: number; onReview: () => void; onOpen: (v: VocabView) => void }) {
  const { t } = useI18n()
  const counts = byLevel(words)
  const top = Math.max(1, ...counts)
  const learned = words.filter((w) => w.status === 'learned').length
  const label = (level: number): string => (level === 0 ? t('vh.new') : level === 6 ? t('vh.deep') : t('srs.lv', { n: level }))
  const links: { view: VocabView; icon: string; text: Key }[] = [
    { view: 'list', icon: 'ph-list-bullets', text: 'vocab.tabList' },
    { view: 'sets', icon: 'ph-stack', text: 'vocab.tabSets' },
    { view: 'quiz', icon: 'ph-question', text: 'vocab.tabQuiz' },
    { view: 'plan', icon: 'ph-calendar-check', text: 'srs.tab' },
    { view: 'settings', icon: 'ph-sliders-horizontal', text: 'vh.settings' },
  ]
  return (
    <div data-vocab-home style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card elev-sm" data-vh-stats style={{ padding: 20, gap: 14 }}>
        <div className="card-kicker">{t('vh.stats')}</div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 40, fontWeight: 500, letterSpacing: '-.02em' }} data-vh-learned={learned}>{learned.toLocaleString()}</span>
          <span style={{ fontSize: 18, color: 'var(--color-neutral-400)' }} data-vh-total={words.length}>/ {words.length.toLocaleString()}</span>
          <span className="card-meta">{t('vh.learned')}</span>
        </div>
        <div role="img" aria-label={t('vh.chart')} style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 8, alignItems: 'end', height: 150 }}>
          {counts.map((n, level) => (
            <div key={level} data-vh-bar={level} data-count={n} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', gap: 4, height: '100%' }}>
              <span style={{ fontSize: 12, color: 'var(--color-neutral-400)' }}>{n}</span>
              <div style={{ width: '100%', maxWidth: 44, height: n ? `${Math.max(4, (n / top) * 100)}%` : 3, borderRadius: 6, background: 'var(--color-accent)', opacity: n ? 0.3 + 0.7 * (level / 6) : 0.25, transition: 'height .3s' }} />
            </div>
          ))}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 8 }}>
          {counts.map((_n, level) => <span key={level} className="card-meta" style={{ textAlign: 'center', fontSize: 11 }}>{label(level)}</span>)}
        </div>
      </div>

      <div className="card elev-md" data-vh-new={waiting} style={{ padding: 20, gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
          <span style={{ fontSize: 40, fontWeight: 500, letterSpacing: '-.02em' }} data-vh-new-count={waiting}>{waiting.toLocaleString()}</span>
          <span style={{ fontSize: 15 }}>{t('vh.newWords')}</span>
        </div>
        <div className="card-meta">{waiting > 0 ? `${t('vh.learnSession', { n: learnSession })} · ${t('vh.learnSub')}` : t('vh.noneNew')}</div>
        <button type="button" className="btn btn-primary" data-vh-learn disabled={waiting === 0} onClick={() => onOpen('learn')} style={{ justifyContent: 'center', padding: '14px 20px' }}><i className="ph ph-target" />{t('vh.learnNow')}</button>
      </div>

      <div className="card elev-md" data-vh-due style={{ padding: 20, gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
          <span style={{ fontSize: 40, fontWeight: 500, letterSpacing: '-.02em', color: 'var(--color-accent)' }} data-vh-due-count={due}>{due.toLocaleString()}</span>
          <span style={{ fontSize: 15 }}>{t('vh.due')}</span>
        </div>
        {due > 0 ? <div className="card-meta">{t('vh.session', { n: session })}</div> : <div className="card-meta">{t(waiting > 0 ? 'vh.learnFirst' : 'vh.none')}</div>}
        <button type="button" className="btn btn-primary" data-vh-review disabled={due === 0 || session === 0} onClick={onReview} style={{ justifyContent: 'center', padding: '14px 20px' }}><i className="ph ph-play" />{t('vh.reviewNow')}</button>
      </div>

      <div className="card elev-sm" data-vh-links style={{ padding: '4px 16px', gap: 0 }}>
        {links.map((l) => (
          <button key={l.view} type="button" data-vh-open={l.view} onClick={() => onOpen(l.view)} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 0', border: 0, borderBottom: '1px solid var(--color-divider)', background: 'none', color: 'inherit', font: 'inherit', cursor: 'pointer', textAlign: 'left' }}>
            <i className={`ph ${l.icon}`} style={{ fontSize: 22, color: 'var(--color-accent)' }} />
            <span style={{ flex: 1, fontSize: 15, fontWeight: 500 }}>{t(l.text)}</span>
            <i className="ph ph-caret-right" style={{ color: 'var(--color-neutral-400)' }} />
          </button>
        ))}
      </div>
    </div>
  )
}

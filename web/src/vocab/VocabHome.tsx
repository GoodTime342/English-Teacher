import { useI18n, type Key } from '../i18n'
import type { Backend } from '../backend'
import { useLoad } from '../ui/hooks'
import { familyOf, lookOf } from './packGroups'
import { byLevel } from './reviewQueue'
import type { VocabWord } from '../types'

export type VocabView = 'home' | 'learn' | 'cards' | 'quiz' | 'list' | 'plan' | 'sets' | 'settings'

/** The Vocabulary page at a glance: how many words you know and how well, how many are due and a button to review them, and the way to
 *  everything else (your words, word sets, the quiz, the review plan, the review settings). */
export default function VocabHome({ backend, words, due, session, waiting, onReview, onOpen, onPack }: { backend: Backend; words: VocabWord[]; due: number; session: number; waiting: number; onReview: () => void; onOpen: (v: VocabView) => void; onPack: (id: string | null) => void }) {
  const { t, lang } = useI18n()
  const packs = useLoad(() => backend.packs()) // the ready-made word sets shown at the bottom
  const counts = byLevel(words)
  const top = Math.max(1, ...counts)
  const learned = words.filter((w) => w.status === 'learned').length
  const label = (level: number): string => (level === 0 ? t('vh.new') : level === 6 ? t('vh.deep') : t('srs.lv', { n: level }))
  const links: { view: VocabView; icon: string; text: Key }[] = [
    { view: 'list', icon: 'ph-list-bullets', text: 'vocab.tabList' },
    { view: 'plan', icon: 'ph-calendar-check', text: 'srs.tab' },
    { view: 'settings', icon: 'ph-sliders-horizontal', text: 'vh.settings' },
  ]
  // one thing to do now: review what is due, else learn new words, else nothing
  const next: 'review' | 'learn' | 'none' = due > 0 ? 'review' : waiting > 0 ? 'learn' : 'none'
  const big = next === 'learn' ? waiting : due
  return (
    <div data-vocab-home style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="card elev-sm" data-vh-stats style={{ padding: 20, gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 36, fontWeight: 500, letterSpacing: '-.02em' }} data-vh-learned={learned}>{learned.toLocaleString()}</span>
          <span style={{ fontSize: 17, color: 'var(--color-neutral-400)' }} data-vh-total={words.length}>/ {words.length.toLocaleString()}</span>
          <span className="card-meta">{t('vh.learned')}</span>
        </div>
        <div role="img" aria-label={t('vh.chart')} style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 8, alignItems: 'end', height: 110 }}>
          {counts.map((n, level) => (
            <div key={level} data-vh-bar={level} data-count={n} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', gap: 4, height: '100%' }}>
              <span style={{ fontSize: 12, color: 'var(--color-neutral-400)' }}>{n}</span>
              <div style={{ width: '100%', maxWidth: 40, height: n ? `${Math.max(4, (n / top) * 100)}%` : 3, borderRadius: 6, background: 'var(--color-accent)', opacity: n ? 0.3 + 0.7 * (level / 6) : 0.25, transition: 'height .3s' }} />
            </div>
          ))}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 8 }}>
          {counts.map((_n, level) => <span key={level} className="card-meta" style={{ textAlign: 'center', fontSize: 11 }}>{label(level)}</span>)}
        </div>
      </div>

      <div className="card elev-md" data-vh-next={next} style={{ padding: 20, gap: 12 }}>
        {next === 'none' ? (
          <div className="card-meta" data-vh-none>{t('vh.none')}</div>
        ) : (
          <>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
              <span style={{ fontSize: 36, fontWeight: 500, letterSpacing: '-.02em', color: 'var(--color-accent)' }} data-vh-due-count={due} data-vh-new-count={waiting}>{big.toLocaleString()}</span>
              <span style={{ fontSize: 15 }}>{t(next === 'learn' ? 'vh.newWords' : 'vh.due')}</span>
            </div>
            {next === 'review' && <div className="card-meta">{t('vh.session', { n: session })}</div>}
            {next === 'review' ? (
              <button type="button" className="btn btn-primary" data-vh-review disabled={session === 0} onClick={onReview} style={{ justifyContent: 'center', padding: '14px 20px' }}><i className="ph ph-play" />{t('vh.reviewNow')}</button>
            ) : (
              <button type="button" className="btn btn-primary" data-vh-learn onClick={() => onOpen('learn')} style={{ justifyContent: 'center', padding: '14px 20px' }}><i className="ph ph-target" />{t('vh.learnNow')}</button>
            )}
          </>
        )}
        {next === 'review' && waiting > 0 && (
          <button type="button" className="btn btn-secondary" data-vh-learn onClick={() => onOpen('learn')} style={{ justifyContent: 'center', padding: '12px 20px' }}><i className="ph ph-target" />{t('vh.learnMore', { n: waiting })}</button>
        )}
      </div>

      <div data-vh-links style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {links.map((l) => (
          <button key={l.view} type="button" className="btn btn-ghost" data-vh-open={l.view} onClick={() => onOpen(l.view)} style={{ padding: '8px 14px', border: '1px solid var(--color-divider)' }}>
            <i className={`ph ${l.icon}`} style={{ color: 'var(--color-accent)' }} />{t(l.text)}
          </button>
        ))}
      </div>

      {packs.data && packs.data.length > 0 && (
        <section data-vh-explore style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
            <h3 style={{ margin: 0, fontSize: 20 }}>{t('vh.explore')}</h3>
            <button type="button" className="btn btn-ghost" data-vh-see-all onClick={() => onPack(null)} style={{ padding: '4px 8px' }}>{t('vh.seeAll')}</button>
          </div>
          <div className="card-meta">{t('vh.exploreSub')}</div>
          <div data-vh-packs style={{ display: 'flex', gap: 12, overflowX: 'auto', scrollSnapType: 'x proximity', paddingBottom: 8 }}>
            {packs.data.slice(0, 10).map((p) => {
              const look = lookOf(familyOf(p.set))
              const done = p.added + p.known
              return (
                <button key={p.id} type="button" className="card elev-sm" data-vh-pack={p.id} onClick={() => onPack(p.id)} style={{ flex: '0 0 190px', scrollSnapAlign: 'start', padding: 0, gap: 0, overflow: 'hidden', textAlign: 'left', border: 0, color: 'inherit', font: 'inherit', cursor: 'pointer' }}>
                  <div style={{ height: 84, display: 'flex', alignItems: 'center', justifyContent: 'center', background: `color-mix(in srgb, ${look.color} 22%, transparent)` }}>
                    <i className={`ph ${look.icon}`} style={{ fontSize: 38, color: look.color }} />
                  </div>
                  <div style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ fontSize: 15, fontWeight: 500, lineHeight: 1.25, minHeight: 38 }}>{lang === 'vi' ? p.title_vi : p.title}</div>
                    <div className="card-meta" style={{ fontSize: 12 }}>{t('vh.packWords', { n: p.total })}{done > 0 ? ` · ${done}/${p.total}` : ''}</div>
                  </div>
                </button>
              )
            })}
          </div>
        </section>
      )}
    </div>
  )
}

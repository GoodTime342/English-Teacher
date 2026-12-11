import { useI18n, type Key } from '../i18n'
import type { Backend } from '../backend'
import { useLoad } from '../ui/hooks'
import { lookOfPack, suggestedPacks } from './packGroups'
import { byLevel } from './reviewQueue'
import type { VocabWord } from '../types'
import cardsPhoto from '../assets/vocabulary-cards.webp'

export type VocabView = 'home' | 'learn' | 'cards' | 'quiz' | 'list' | 'plan' | 'sets' | 'settings'

/** The Vocabulary page at a glance: how many words you know and how well, how many are due and a button to review them, and the way to
 *  everything else (your words, word sets, the quiz, the review plan, the review settings). */
export default function VocabHome({ backend, words, due, session, waiting, onReview, onOpen, onPack }: { backend: Backend; words: VocabWord[]; due: number; session: number; waiting: number; onReview: () => void; onOpen: (v: VocabView) => void; onPack: (id: string | null) => void }) {
  const { t, lang } = useI18n()
  const packs = useLoad(() => backend.packs()) // the ready-made word sets shown at the bottom
  const counts = byLevel(words)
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
    <div data-vocab-home style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
        <section className={next === 'none' ? 'vocab-hero' : 'due-hero vocab-hero'} data-vh-next={next} aria-label={t(next === 'learn' ? 'vh.newWords' : next === 'review' ? 'vh.due' : 'vocab.title')}>
          <div className="vocab-hero-copy">
            {next === 'none' ? (
              <>
                <i className="ph ph-check-circle" aria-hidden />
                <div data-vh-none className="vocab-hero-label">{t('vh.none')}</div>
                <button type="button" className="btn btn-primary" onClick={() => onPack(null)}><i className="ph ph-stack" />{t('vh.addFromSet')}</button>
              </>
            ) : (
              <>
                <div className="kicker">{t(next === 'learn' ? 'vh.readyLearn' : 'vh.dueToday')}</div>
                <div className="due-big" data-vh-due-count={due} data-vh-new-count={waiting}>{big.toLocaleString()}</div>
                <div className="vocab-hero-label">{t(next === 'learn' ? 'vh.newWords' : 'vh.due')}</div>
                {next === 'review' && <div>{t('vh.session', { n: session })}</div>}
                {next === 'review' ? (
                  <button type="button" className="btn btn-primary" data-vh-review disabled={session === 0} onClick={onReview}><i className="ph ph-play" />{t('vh.reviewNow')}</button>
                ) : (
                  <button type="button" className="btn btn-primary" data-vh-learn onClick={() => onOpen('learn')}><i className="ph ph-target" />{t('vh.learnNow')}</button>
                )}
              </>
            )}
          </div>
          <img src={cardsPhoto} className="vocab-hero-photo" alt="" width="900" height="600" loading="lazy" />
        </section>
        {next === 'review' && waiting > 0 && (
          <section className="card elev-sm" style={{ flex: '2 1 260px', padding: 24, gap: 8, justifyContent: 'space-between' }}>
            <div>
              <div className="kicker">{t('vh.readyLearn')}</div>
              <div style={{ fontFamily: 'var(--font-heading)', fontSize: 40, lineHeight: 1.1 }}>{t('vh.nNew', { n: waiting })}</div>
            </div>
            <button type="button" className="btn btn-dark" data-vh-learn onClick={() => onOpen('learn')}><i className="ph ph-target" />{t('vh.learnMore', { n: waiting })}</button>
          </section>
        )}
      </div>

      <section className="card elev-sm" data-vh-stats style={{ padding: 24, gap: 14 }} aria-label={t('vh.chart')}>
        <div className="section-head">
          <h3>{t('vh.remember')}</h3>
          <span className="card-meta"><b data-vh-learned={learned} style={{ color: 'var(--color-text)' }}>{learned.toLocaleString()}</b>&nbsp;/&nbsp;<span data-vh-total={words.length}>{words.length.toLocaleString()}</span>&nbsp;{t('vh.learned')}</span>
        </div>
        <div className="mem-bar" aria-hidden>
          {counts.map((n, level) => n > 0 && <span key={level} style={{ flex: n, background: `var(--mem-${level}, ${MEM[level]})` }} />)}
          {words.length === 0 && <span style={{ flex: 1, background: 'var(--color-sunk)' }} />}
        </div>
        <div className="mem-legend">
          {counts.map((n, level) => (
            <div key={level} data-vh-bar={level} data-count={n}><span style={{ background: `var(--mem-${level}, ${MEM[level]})` }} /><span><b>{n}</b><br /><span className="card-meta" style={{ display: 'inline' }}>{label(level)}</span></span></div>
          ))}
        </div>
      </section>

      <div data-vh-links className="explore" style={{ display: 'flex', flexWrap: 'wrap' }}>
        {links.map((l) => (
          <button key={l.view} type="button" className="tile" data-vh-open={l.view} onClick={() => onOpen(l.view)} style={{ flex: '1 1 180px' }}>
            <i className={`ph ${l.icon}`} />{t(l.text)}<i className="ph ph-caret-right" style={{ marginLeft: 'auto', fontSize: 16, color: 'var(--color-muted)' }} />
          </button>
        ))}
      </div>

      {packs.data && packs.data.length > 0 && (
        <section data-vh-explore style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="section-head">
            <h2>{t('vh.explore')}</h2>
            <button type="button" className="link" data-vh-see-all onClick={() => onPack(null)}>{t('vh.seeAll')}</button>
          </div>
          <div className="card-meta" style={{ fontSize: 14 }}>{t('vh.exploreSub')}</div>
          <div data-vh-packs className="set-grid">
            {suggestedPacks(packs.data).map((p) => {
              const look = lookOfPack(p)
              const done = p.added + p.known
              return (
                <button key={p.id} type="button" className="set-card" data-vh-pack={p.id} onClick={() => onPack(p.id)}>
                  <span className="set-ico" style={{ background: `color-mix(in srgb, ${look.color} 20%, var(--color-surface))`, color: look.color }}><i className={`ph ${look.icon}`} /></span>
                  <span style={{ fontWeight: 700, lineHeight: 1.25 }}>{(lang === 'vi' ? p.title_vi : p.title).replace(/ · \d+$/, '')}</span>
                  {p.sample && p.sample.length > 0 && <span className="card-meta" style={{ fontStyle: 'italic' }}>{p.sample.slice(0, 3).join(' · ')}…</span>}
                  <span className="bar" style={{ height: 6 }}><span style={{ width: `${p.total ? (done / p.total) * 100 : 0}%` }} /></span>
                  <span className="card-meta">{t('vh.packWords', { n: p.total })}{done > 0 ? ` · ${done}/${p.total}` : ''}</span>
                </button>
              )
            })}
          </div>
        </section>
      )}
    </div>
  )
}

/** The colour of each memory level, from new (0) to deep (6): sand, through the accent, to green. */
const MEM = ['#d9c9ae', '#e8b27a', '#d98a4e', '#c67139', '#a65524', '#6f8a4c', '#3f6b2a']

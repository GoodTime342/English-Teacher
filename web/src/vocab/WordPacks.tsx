import { useEffect, useState } from 'react'
import type { Backend } from '../backend'
import { useLoad } from '../ui/hooks'
import { Pending } from '../ui/Pending'
import { useI18n, type Key } from '../i18n'
import Modal from '../ui/Modal'
import PronounceButtons from '../audio/PronounceButtons'
import { englishUnder, meaningOf } from './meaning'
import { groupPacks, isTopic, lookOfPack, topicCards, type PackFamily } from './packGroups'
import type { PackCard, PackSummary, PackWord } from '../types'
import { POS_LIST } from './wordForm'
import { GOALS, bumpPace, readPace, reachedNow, setPaceGoal, type Pace } from './packPace'
import './lists.css'

const pct = (p: PackSummary) => (p.total ? Math.round(((p.added + p.known) / p.total) * 100) : 0)
/** The set to carry on with: the furthest one that is started and not finished. */
const inProgress = (packs: PackSummary[]) => packs.filter((p) => p.added + p.known > 0 && p.left > 0).sort((a, b) => pct(b) - pct(a))[0] ?? null

/** A set's square: its topic's or family's colour and icon, with the part number when the set has parts. */
function Tile({ pack }: { pack: PackSummary }) {
  const look = lookOfPack(pack)
  return (
    <span aria-hidden className="ws-tile" style={{ background: look.color }}>
      <i className={`ph ${look.icon}`} />
      {pack.parts > 1 && <b>{pack.part}</b>}
    </span>
  )
}

/** The first words of a package, so its card says what is in it. */
const sampleOf = (p: PackSummary) => (p.sample && p.sample.length ? `${p.sample.join(', ')}…` : '')
const BANDS = ['A1-A2', 'B1-B2', 'C1-C2'] as const

/** Word sets: ready-made lists (TOEIC, business, everyday English, CEFR levels). Open one, and for each word either put it in your
 *  own list or say you already know it; the next word of the set comes up. */
export default function WordPacks({ backend, packId, onPack, onAdded }: { backend: Backend; packId: string | null; onPack: (id: string | null) => void; onAdded: () => void }) {
  const { t, lang } = useI18n()
  const list = useLoad(() => backend.packs())
  const [card, setCard] = useState<PackCard | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [overview, setOverview] = useState<PackWord[] | null>(null) // the whole package, when its pop-up is open
  const [preview, setPreview] = useState<{ pack: PackSummary; words: PackWord[] } | null>(null) // a package looked at before opening it
  const [undo, setUndo] = useState<{ pack: string; id: number; word: string } | null>(null)
  const [pace, setPace] = useState<Pace>(() => readPace(localStorage))
  const [paused, setPaused] = useState<'later' | 'goal' | null>(null) // the rest of the set kept for another day
  const title = (p: PackSummary) => (lang === 'vi' ? p.title_vi : p.title)
  const pos = (p: string) => ((POS_LIST as readonly string[]).includes(p) ? t(`pos.${p}` as Key) : p)

  async function run(fn: () => Promise<PackCard>, after?: () => void) {
    setBusy(true)
    setError(false)
    try {
      setCard(await fn())
      after?.()
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  // the set that is open is in the address (/vocabulary/sets/<id>): opening or closing one changes the address, and the address decides what shows
  const open = (id: string) => (setUndo(null), setPaused(null), onPack(id))
  const close = () => (setUndo(null), setPaused(null), onPack(null))
  const shown = card?.pack.id
  useEffect(() => {
    if (packId && shown !== packId) void run(() => backend.pack(packId))
    if (!packId && shown) {
      setCard(null)
      setUndo(null)
      setPaused(null)
      list.reload()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [packId])
  // one more word done today: at the day's goal the set stops by itself, and the rest waits for later (the learner can go on)
  const counted = () => {
    const now = bumpPace(localStorage)
    setPace(now)
    if (reachedNow(now)) setPaused('goal')
  }
  const add = (c: PackCard) => run(() => backend.packAdd(c.pack.id, c.word!.id), () => (setUndo(null), onAdded(), counted()))
  const know = (c: PackCard) => run(() => backend.packKnown(c.pack.id, c.word!.id), () => (setUndo({ pack: c.pack.id, id: c.word!.id, word: c.word!.word }), counted()))
  const later = () => (setUndo(null), setPaused('later'))
  const goal = (g: number) => setPace(setPaceGoal(localStorage, g))
  const back = () => undo && run(() => backend.packUnknown(undo.pack, undo.id), () => setUndo(null))

  if (!card) {
    if (!list.data) return <Pending error={list.error} reload={list.reload} />
    const families = groupPacks(list.data)
    const going = inProgress(list.data)
    const openLabel = (p: PackSummary) => (p.left === 0 ? t('pk.review') : p.added + p.known > 0 ? t('pk.continue') : t('pk.start'))
    return (
      <div data-packs className="ws">
        {list.data.length === 0 && <div data-pack-none className="empty">{t('pk.none')}</div>}
        {error && <div role="alert" style={{ fontSize: 13, color: 'var(--color-danger)' }}>{t('vocab.errGeneric')}</div>}
        {going && (
          <section className="ws-hero" data-pack-going={going.id} aria-label={t('ws.going')}>
            <Tile pack={going} />
            <div className="ws-hero-body">
              <div className="kicker">{going.parts > 1 ? t('ws.continue', { k: going.part, n: going.parts }) : `${t('pk.continue')}${going.band ? ` · ${going.band.replace('-', '–')}` : ''}`}</div>
              <div className="ws-hero-title">{title(going)}</div>
              <div className="bar"><span style={{ width: `${pct(going)}%` }} /></div>
              <div className="card-meta">{t('pk.progress', { done: going.added + going.known, total: going.total })} · {t('ws.known', { n: going.known })}</div>
            </div>
            <button type="button" className="btn btn-primary btn-lg" data-pack-continue disabled={busy} onClick={() => open(going.id)}>{t('pk.continue')}<i className="ph ph-arrow-right" /></button>
          </section>
        )}
        {families.map((f) => isTopic(f.sets[0]?.set ?? '') ? (
          <TopicShelf key={f.family} family={f} busy={busy} going={going?.id ?? null} onOpen={open} onPreview={(p) => backend.packWords(p.id).then((w) => setPreview({ pack: p, words: w }), () => setError(true))} />
        ) : (
          <section key={f.family} data-pack-family={f.family} className="ws-family">
            <div className="ws-family-head">
              <h2 data-pack-family-title>{t(`pk.family.${f.family}` as Key)}</h2>
              <span>{t('pk.familyCount', { sets: f.sets.length, done: f.done, total: f.total })}</span>
            </div>
            {f.sets.map((g) => {
              const first = g.items[0]
              return (
                <details key={g.set} data-pack-set={g.set} className="ws-set" open={g.done > 0 || f.sets.length === 1}>
                  <summary>
                    <span className="ws-set-title"><i className="ph ph-caret-right" />{title(first)}</span>
                    <span className="ws-set-sub">{lang === 'vi' ? first.description_vi : first.description}</span>
                    <span className="ws-set-count" data-set-count>{t('pk.setCount', { done: g.done, total: g.total, n: g.items.length })}</span>
                  </summary>
                  <div className="ws-grid">
                    {g.items.map((p) => {
                      const done = p.left === 0
                      return (
                        <div key={p.id} className="ws-card" data-pack={p.id} data-done={done}>
                          <div className="ws-card-top">
                            <Tile pack={p} />
                            {done ? <span className="ws-badge ok">{t('ws.done')}</span> : p.id === going?.id ? <span className="ws-badge">{t('ws.now')}</span> : null}
                          </div>
                          {p.parts > 1 && <div className="ws-card-kicker">{t('pk.part', { k: p.part, n: p.parts })}</div>}
                          <div className="ws-card-title">{sampleOf(p) || (p.parts > 1 ? t('pk.part', { k: p.part, n: p.parts }) : title(p))}</div>
                          <div className="ws-card-meta">
                            <span data-pack-total>{t('pk.words', { n: p.total })}</span>
                            <span data-pack-count>{t('pk.progress', { done: p.added + p.known, total: p.total })}</span>
                          </div>
                          <div className={`bar${done ? ' ok' : ''}`}><span data-pack-bar style={{ width: `${pct(p)}%` }} /></div>
                          <div className="ws-card-acts">
                            <button className="btn btn-secondary" data-pack-preview disabled={busy} onClick={() => backend.packWords(p.id).then((w) => setPreview({ pack: p, words: w }), () => setError(true))}>{t('pk.preview')}</button>
                            <button className="btn ws-btn-dark" data-pack-open disabled={busy} onClick={() => open(p.id)}>{openLabel(p)}</button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </details>
              )
            })}
          </section>
        ))}
        {preview && <WordsModal pack={preview.pack} words={preview.words} title={preview.pack.parts > 1 ? `${title(preview.pack)} · ${t('pk.part', { k: preview.pack.part, n: preview.pack.parts })}` : title(preview.pack)} onClose={() => setPreview(null)} />}
      </div>
    )
  }

  const p = card.pack
  const w = card.word
  return (
    <div data-pack-study={p.id} className="ws-study">
      <div className="ws-study-head">
        <button className="btn btn-ghost" data-pack-back onClick={close}><i className="ph ph-arrow-left" />{t('pk.all')}</button>
        <button className="btn btn-secondary" data-pack-overview disabled={busy} onClick={() => backend.packWords(p.id).then(setOverview, () => setError(true))} style={{ marginLeft: 'auto' }}><i className="ph ph-list-bullets" />{t('pk.overview')}</button>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div className="kicker">{p.parts > 1 ? t('pk.part', { k: p.part, n: p.parts }) : p.band ? p.band.replace('-', '–') : ''}</div>
        <div className="ws-study-title">{title(p)}</div>
        <div className="bar"><span style={{ width: `${pct(p)}%` }} /></div>
        <span className="card-meta" data-pack-count>
          {t('pk.progress', { done: p.added + p.known, total: p.total })}
          {pace.goal > 0 && <span data-pack-today> · {t('pk.today', { n: Math.min(pace.n, pace.goal), goal: pace.goal })}</span>}
        </span>
      </div>
      {error && <div role="alert" style={{ fontSize: 13, color: 'var(--color-danger)' }}>{t('vocab.errGeneric')}</div>}
      {w && paused ? (
        <div className="ws-word ws-later" data-pack-later={paused}>
          <i className={`ph-fill ${paused === 'goal' ? 'ph-trophy' : 'ph-bookmark-simple'}`} style={{ fontSize: 40, color: 'var(--color-accent)' }} aria-hidden />
          <div style={{ fontSize: 22, fontWeight: 700 }}>{paused === 'goal' ? t('pk.goalDone', { n: pace.goal }) : t('pk.laterTitle', { n: p.left })}</div>
          <div className="card-meta">{paused === 'goal' ? t('pk.goalText', { n: p.left }) : t('pk.laterText')}</div>
          <div className="ws-goal" role="group" aria-label={t('pk.goalLabel')}>
            <span>{t('pk.goalLabel')}</span>
            {GOALS.map((g) => (
              <button key={g} type="button" className="pill" aria-pressed={pace.goal === g} data-pack-goal={g} onClick={() => goal(g)}>{g ? t('pk.goalN', { n: g }) : t('pk.goalNone')}</button>
            ))}
          </div>
          <div className="ws-word-acts">
            <button className="btn btn-primary" data-pack-later-done onClick={close}><i className="ph ph-check" />{t('pk.laterDone')}</button>
            <button className="btn btn-secondary" data-pack-go-on onClick={() => setPaused(null)}><i className="ph ph-arrow-right" />{t('pk.goOn')}</button>
          </div>
        </div>
      ) : w ? (
        <div className="ws-word" data-pack-word={w.word}>
          {w.image && <img className="ws-word-img" src={w.image} alt="" referrerPolicy="no-referrer" />}
          <div className="ws-word-head">
            <span className="ws-w">{w.word}</span>
            {w.pos && <span className="wl-meta"><i>{pos(w.pos)}</i></span>}
            <span className="wl-level">{w.level}</span>
            <PronounceButtons word={w.word} />
          </div>
          {meaningOf(w) && <div style={{ fontSize: 17, fontWeight: 600, overflowWrap: 'anywhere' }}>{meaningOf(w)}</div>}
          {englishUnder(w) && <div className="wl-en">{englishUnder(w)}</div>}
          {w.example && <div className="wl-ex" style={{ fontSize: 15 }}>“{w.example}”</div>}
          <div className="ws-word-acts">
            <button className="btn btn-primary" data-pack-add disabled={busy} onClick={() => add(card)}><i className="ph ph-plus" />{t('pk.add')}</button>
            <button className="btn btn-secondary" data-pack-know disabled={busy} onClick={() => know(card)}><i className="ph ph-check" />{t('pk.know')}</button>
            <button className="btn btn-ghost ws-later-btn" data-pack-later-btn disabled={busy} onClick={later} title={t('pk.laterHint')}><i className="ph ph-bookmark-simple" />{t('pk.later')}</button>
          </div>
        </div>
      ) : (
        <div className="ws-word" data-pack-finished>
          <i className="ph-fill ph-confetti" style={{ fontSize: 40, color: 'var(--color-accent)' }} aria-hidden />
          <div style={{ fontSize: 22, fontWeight: 700 }}>{t('pk.finished')}</div>
          <div className="card-meta">{t('pk.finishedText', { added: p.added, known: p.known })}</div>
          <button className="btn btn-secondary" onClick={close} style={{ alignSelf: 'flex-start' }}>{t('pk.all')}</button>
        </div>
      )}
      {undo && <div data-pack-undo className="card-meta" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>{t('pk.knownNote', { word: undo.word })}<button className="btn btn-ghost" data-pack-undo-btn disabled={busy} onClick={back}>{t('pk.undo')}</button></div>}
      {overview && <WordsModal pack={p} words={overview} title={`${t('pk.overviewTitle')} · ${title(p)}${p.parts > 1 ? ` · ${t('pk.part', { k: p.part, n: p.parts })}` : ''}`} onClose={() => setOverview(null)} />}
      <div className="card-meta" data-pack-source style={{ fontSize: 12 }}>
        {t('pk.source')}: {p.url ? <a href={p.url} target="_blank" rel="noreferrer" style={{ color: 'var(--color-accent-ink)' }}>{p.source}</a> : p.source}{p.license ? ` · ${p.license}` : ''}
      </div>
    </div>
  )
}

/** The themed sets (Food and cooking, Travel...): one card each, with the topic's icon, the levels and the first words, filtered by level. */
function TopicShelf({ family, busy, going, onOpen, onPreview }: { family: PackFamily; busy: boolean; going: string | null; onOpen: (id: string) => void; onPreview: (p: PackSummary) => void }) {
  const { t, lang } = useI18n()
  const [band, setBand] = useState<string>('all')
  const items = family.sets.flatMap((g) => g.items)
  const shown = topicCards(items, band === 'all' ? null : band)
  const label = (p: PackSummary) => (p.left === 0 ? t('pk.review') : p.added + p.known > 0 ? t('pk.continue') : t('pk.start'))
  return (
    <section data-pack-family={family.family} className="ws-family">
      <div className="ws-family-head">
        <h2 data-pack-family-title>{t('pk.family.topic')}</h2>
        <span>{t('ws.topicCount', { n: topicCards(items, null).length, sets: items.length })}</span>
      </div>
      <div className="ws-sub">{t('ws.topicSub')}</div>
      <div className="pills" role="group" aria-label={t('ws.level')} data-topic-bands>
        {(['all', ...BANDS] as string[]).map((b) => (
          <button key={b} type="button" className="pill" aria-pressed={band === b} data-topic-band={b} onClick={() => setBand(b)}>
            {b === 'all' ? t('ws.allLevels') : b.replace('-', '–')}
            <span className="ws-pill-n">{topicCards(items, b === 'all' ? null : b).length}</span>
          </button>
        ))}
      </div>
      <div className="ws-grid ws-topics">
        {shown.map(({ pack: p, k, n }) => {
          const done = p.left === 0
          const look = lookOfPack(p)
          return (
            <div key={p.id} className="ws-card ws-topic" data-pack={p.id} data-done={done} style={{ ['--topic' as string]: look.color }}>
              <div className="ws-card-top">
                <span aria-hidden className="ws-tile" style={{ background: look.color }}><i className={`ph ${look.icon}`} /></span>
                <span className="ws-band">{p.band?.replace('-', '–')}{n > 1 ? ` · ${k}/${n}` : ''}</span>
              </div>
              <div className="ws-card-title">{(lang === 'vi' ? p.title_vi : p.title).replace(/ · \d+$/, '')}</div>
              {p.sample && p.sample.length > 0 && <div className="ws-sample">{p.sample.join(' · ')}…</div>}
              <div className="ws-card-meta">
                <span data-pack-total>{t('pk.words', { n: p.total })}</span>
                {p.added + p.known > 0 && <span data-pack-count>{t('pk.progress', { done: p.added + p.known, total: p.total })}</span>}
                {done ? <span className="ws-badge ok">{t('ws.done')}</span> : p.id === going ? <span className="ws-badge">{t('ws.now')}</span> : null}
              </div>
              <div className={`bar${done ? ' ok' : ''}`}><span data-pack-bar style={{ width: `${pct(p)}%` }} /></div>
              <div className="ws-card-acts">
                <button className="btn btn-secondary" data-pack-preview disabled={busy} onClick={() => onPreview(p)}>{t('pk.preview')}</button>
                <button className="btn ws-btn-dark" data-pack-open disabled={busy} onClick={() => onOpen(p.id)}>{label(p)}</button>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}

/** The words of a package, each with where the learner stands (used to look at a package before opening it, and from inside it). */
function WordsModal({ pack, words, title, onClose }: { pack: PackSummary; words: PackWord[]; title: string; onClose: () => void }) {
  const { t } = useI18n()
  const pos = (p: string) => ((POS_LIST as readonly string[]).includes(p) ? t(`pos.${p}` as Key) : p)
  return (
    <Modal title={title} onClose={onClose} width={520}>
      <div className="card-meta" data-overview-count>{t('pk.progress', { done: pack.added + pack.known, total: pack.total })}</div>
      <div data-pack-overview-list style={{ display: 'flex', flexDirection: 'column' }}>
        {words.map((o) => (
          <div key={o.id} data-overview-word={o.word} data-status={o.status} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: '1px solid var(--color-divider)', fontSize: 14 }}>
            <i className={`ph ${o.status === 'added' ? 'ph-check-circle' : o.status === 'known' ? 'ph-check' : 'ph-circle'}`} style={{ color: o.status === 'todo' ? 'var(--color-neutral-400)' : 'var(--color-accent)', fontSize: 18 }} />
            <span style={{ flex: 1 }}>{o.word}<span style={{ marginLeft: 8, fontSize: 12, fontStyle: 'italic', color: 'var(--color-neutral-400)' }}>{pos(o.pos)}</span></span>
            <span className="tag tag-neutral">{o.level}</span>
            <span className="card-meta" style={{ minWidth: 96, textAlign: 'right' }}>{t(`pk.st.${o.status}` as Key)}</span>
          </div>
        ))}
      </div>
    </Modal>
  )
}

import FeatureHeading from '../ui/FeatureHeading'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Backend } from '../backend'
import CoachModal from './CoachModal'
import { band, tone } from './scoreBand'
import Ring from '../ui/Ring'

const TAG = { good: 'ok', close: 'warn', work: 'bad' } as const
import { useLoad } from '../ui/hooks'
import { Pending } from '../ui/Pending'
import { useI18n, type Key } from '../i18n'
import Req from '../ui/Req'
import PronounceButtons from '../audio/PronounceButtons'
import type { PronProgress, PronResult, PronSound, PronWord } from '../types'
import { levelText, levelTitle } from '../vocab/levelText'
import Pagination from '../ui/Pagination'
import { DEFAULT_PAGE_SIZE, clampPage, pageSlice } from '../ui/pageMath'

type Tab = 'mine' | 'sounds' | 'basic' | 'text'

/** The AI Pronunciation Coach: pick something to say (a word of your list, a sound of English, a hard word, or your own sentence),
 *  say it, and get it scored in detail. */
export default function Pronunciation({ backend, sub, onSub }: { backend: Backend; sub: string | null; onSub: (s: string | null) => void }) {
  const { t, lang } = useI18n()
  const tab: Tab = sub === 'sounds' || sub === 'basic' || sub === 'text' ? sub : 'mine' // the tab is in the address (/pronunciation/sounds)
  const setTab = (v: Tab) => onSub(v === 'mine' ? null : v)
  const [practising, setPractising] = useState<string | null>(null)
  const progress = useLoad(() => backend.pronProgress())
  const best = useMemo(() => new Map((progress.data?.items ?? []).map((i) => [i.target.toLowerCase(), i])), [progress.data])
  const scored = useCallback((r: PronResult) => { void r; progress.reload() }, [progress])
  const badge = (target: string) => {
    const b = best.get(target.toLowerCase())
    return b ? <span data-best={b.best} title={t('coach.best', { n: b.best, tries: b.tries })} className={`tag tag-${TAG[tone(b.best)]}`}>{b.best}</span> : null
  }
  const mic = (target: string) => (
    <button type="button" className="btn btn-secondary btn-sm" data-practise={target} aria-label={`${t('coach.practise')}: ${target}`} onClick={() => setPractising(target)} style={{ minHeight: 40, paddingInline: 14 }}><i className="ph ph-microphone" />{t('coach.practise')}</button>
  )

  return (
    <div data-pronunciation style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <FeatureHeading icon="waveform" tone="lilac">
        <div className="kicker">{t('nav.speak')} · {t('pron.kicker')}</div>
        <h1>{t('pron.title')}</h1>
      </FeatureHeading>
      <Summary progress={progress.data} />
      <div role="group" aria-label={t('pron.title')} className="pills">
        {([['mine', 'pron.tabMine'], ['sounds', 'pron.tabSounds'], ['basic', 'pron.tabBasic'], ['text', 'pron.tabText']] as const).map(([v, k]) => (
          <button key={v} type="button" className="pill" aria-pressed={tab === v} onClick={() => setTab(v)}>{t(k)}</button>
        ))}
      </div>
      {tab === 'mine' && <MyWords backend={backend} badge={badge} mic={mic} />}
      {tab === 'sounds' && <Sounds backend={backend} lang={lang} badge={badge} mic={mic} best={best} />}
      {tab === 'basic' && <Basic backend={backend} badge={badge} mic={mic} />}
      {tab === 'text' && <OwnText mic={mic} />}
      {practising && <CoachModal backend={backend} target={practising} onClose={() => setPractising(null)} onScored={scored} />}
    </div>
  )
}

function Summary({ progress }: { progress: PronProgress | null }) {
  const { t } = useI18n()
  if (!progress || progress.items.length === 0) return <div className="card empty" data-pron-summary style={{ padding: 20, flexDirection: 'row', alignItems: 'center' }}><i className="ph ph-microphone" /><span>{t('pron.none')}</span></div>
  const avg = progress.average ?? 0
  return (
    <div className="card elev-sm" data-pron-summary style={{ padding: 20, flexDirection: 'row', gap: 28, alignItems: 'center', flexWrap: 'wrap' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <Ring value={avg} size={76} stroke={8} color={band(avg)} label={`${t('pron.average')}: ${avg}`}><b style={{ fontFamily: 'var(--font-heading)', fontWeight: 400, fontSize: 26 }}>{avg}</b></Ring>
        <div className="card-meta" style={{ fontSize: 14 }}>{t('pron.average')}</div>
      </div>
      <div><div style={{ fontFamily: 'var(--font-heading)', fontSize: 28, lineHeight: 1 }}>{progress.items.length}</div><div className="card-meta">{t('pron.practised')}</div></div>
      <div><div style={{ fontFamily: 'var(--font-heading)', fontSize: 28, lineHeight: 1 }}>{progress.items.reduce((n, i) => n + i.tries, 0)}</div><div className="card-meta">{t('pron.tries')}</div></div>
    </div>
  )
}

type Row = { badge: (s: string) => React.ReactNode; mic: (s: string) => React.ReactNode }

const row = (key: string, children: React.ReactNode) => (
  <div key={key} data-pron-row={key} className="pron-row">{children}</div>
)

function MyWords({ backend, badge, mic }: { backend: Backend } & Row) {
  const { t } = useI18n()
  const list = useLoad(() => backend.vocab())
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(DEFAULT_PAGE_SIZE)
  const [ipa, setIpa] = useState<Record<string, string | null>>({})
  const words = useMemo(() => (list.data?.words ?? []).filter((w) => !w.custom || /^[A-Za-z' -]+$/.test(w.word)).filter((w) => w.word.toLowerCase().includes(q.trim().toLowerCase())).filter((w, i, all) => all.findIndex((x) => x.word.toLowerCase() === w.word.toLowerCase()) === i), [list.data, q]) // a word once, whatever its parts of speech
  const current = clampPage(page, words.length, size)
  const visible = useMemo(() => pageSlice(words, current, size), [words, current, size])
  useEffect(() => {
    const need = visible.map((w) => w.word).filter((w) => !(w in ipa))
    if (need.length) backend.pronIpa(need.slice(0, 60)).then((m) => setIpa((cur) => ({ ...cur, ...m })), () => undefined)
  }, [visible, ipa, backend])
  if (!list.data) return <Pending error={list.error} reload={list.reload} />
  return (
    <div data-pron-mine style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <label className="search" style={{ flex: 'none' }}><i className="ph ph-magnifying-glass" aria-hidden /><input type="search" value={q} onChange={(e) => (setQ(e.target.value), setPage(1))} placeholder={t('pron.searchMine')} aria-label={t('pron.searchMine')} /></label>
      {words.length === 0 && <div className="card empty" style={{ padding: 20 }}><i className="ph ph-cards" />{t('pron.emptyMine')}</div>}
      <div className="card elev-sm" style={{ padding: '4px 20px', gap: 0 }}>
        {visible.map((w) => row(`${w.word}|${w.pos}`, <>
          <span style={{ fontSize: 16, minWidth: 110 }}>{w.word}</span>
          <span style={{ color: 'var(--color-accent-ink)', minWidth: 90 }}>{ipa[w.word] ?? ''}</span>
          <span className="tag tag-neutral" data-level={w.level} title={levelTitle(w, t('level.estimated'), t('level.estimatedAi'))}>{levelText(w)}</span>
          <span style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>{badge(w.word)}{mic(w.word)}</span>
        </>))}
      </div>
      <Pagination page={current} total={words.length} size={size} onPage={setPage} onSize={(n) => (setSize(n), setPage(1))} />
    </div>
  )
}

function Sounds({ backend, lang, badge, mic, best }: { backend: Backend; lang: string; best: Map<string, { best: number }> } & Row) {
  const { t } = useI18n()
  const sounds = useLoad(() => backend.pronSounds())
  const [open, setOpen] = useState<PronSound | null>(null)
  if (!sounds.data) return <Pending error={sounds.error} reload={sounds.reload} />
  const group = (kind: 'vowel' | 'consonant') => (
    <div key={kind} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="section-head">
        <h3>{t(kind === 'vowel' ? 'pron.vowels' : 'pron.consonants')}</h3>
        {kind === 'vowel' && <div className="pron-key" aria-hidden><span data-tone="good">80+</span><span data-tone="close">60–79</span><span data-tone="work">&lt; 60</span><span data-tone="none">{t('pron.notTried')}</span></div>}
      </div>
      <div className="sound-grid">
        {sounds.data!.filter((s) => s.kind === kind).map((s) => {
          const scores = s.examples.map((e) => best.get(e.word.toLowerCase())?.best).filter((n): n is number => n !== undefined)
          const top = scores.length ? Math.max(...scores) : null
          return (
            <button key={s.ipa} type="button" className="sound-tile" data-tone={top === null ? 'none' : tone(top)} data-sound={s.ipa} aria-pressed={open?.ipa === s.ipa} aria-label={`${s.ipa} · ${s.examples[0].word}${top === null ? '' : ` · ${top}`}`} onClick={() => setOpen(open?.ipa === s.ipa ? null : s)}>
              <span className="sound-sym">{s.ipa}</span>
              <span className="sound-ex">{s.examples[0].word}</span>
              {top !== null && <b>{top}</b>}
            </button>
          )
        })}
      </div>
    </div>
  )
  return (
    <div data-pron-sounds className="card elev-sm" style={{ padding: 24, gap: 20 }}>
      {sounds.data.length === 0 ? <div className="empty"><i className="ph ph-wifi-slash" />{t('pron.needServer')}</div> : <>{group('vowel')}{group('consonant')}</>}
      {open && (
        <div className="pron-detail" data-sound-detail={open.ipa} style={{ gap: 12 }}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'baseline' }}><span style={{ fontSize: 40, fontWeight: 500 }}>{open.ipa}</span><span className="card-meta">{t(open.kind === 'vowel' ? 'pron.vowel' : 'pron.consonant')}</span></div>
          <div style={{ fontSize: 14, lineHeight: 1.5 }}>{lang === 'vi' ? open.tip_vi : open.tip_en}</div>
          {open.examples.map((e) => row(e.word, <>
            <span style={{ fontSize: 18, minWidth: 90 }}>{e.word}</span>
            <span style={{ color: 'var(--color-accent-ink)', minWidth: 90 }}>{e.ipa}</span>
            <PronounceButtons word={e.word} />
            <span style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>{badge(e.word)}{mic(e.word)}</span>
          </>))}
        </div>
      )}
    </div>
  )
}

function Basic({ backend, badge, mic }: { backend: Backend } & Row) {
  const { t } = useI18n()
  const words = useLoad(() => backend.pronWords())
  if (!words.data) return <Pending error={words.error} reload={words.reload} />
  const focus = (w: PronWord) => (w.focus.startsWith('final ') ? t('pron.finalSound', { s: w.focus.slice(6) }) : w.focus.startsWith('silent ') ? t('pron.silent', { s: w.focus.slice(7) }) : w.focus === 'stress' ? t('pron.stress') : w.focus)
  return (
    <div data-pron-basic style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div className="card elev-sm" style={{ padding: '4px 16px', gap: 0 }}>
        {words.data.map((w) => row(w.word, <>
          <span style={{ fontSize: 16, minWidth: 130 }}>{w.word}</span>
          <span style={{ color: 'var(--color-accent-ink)', minWidth: 110 }}>{w.ipa}</span>
          <span className="tag tag-neutral">{focus(w)}</span>
          <span style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>{badge(w.word)}{mic(w.word)}</span>
        </>))}
      </div>
    </div>
  )
}

const EXAMPLES = ['I think this is very good', 'Could you tell me the way to the station?', 'I would like a cup of coffee, please']

function OwnText({ mic }: { mic: Row['mic'] }) {
  const { t } = useI18n()
  const [text, setText] = useState('')
  const clean = text.replace(/\s+/g, ' ').trim()
  const ok = clean.length > 0 && /^[A-Za-z0-9 ,.'’!?;:-]+$/.test(clean) && /[A-Za-z]/.test(clean)
  return (
    <div data-pron-text style={{ display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 560 }}>
      <label htmlFor="pron-text" style={{ fontSize: 13 }}>{t('pron.textLabel')}<Req /></label>
      <textarea id="pron-text" className="input" value={text} maxLength={200} rows={2} onChange={(e) => setText(e.target.value)} placeholder={t('pron.textPh')} style={{ borderRadius: 18, padding: 12 }} />
      {clean && !ok && <div role="alert" style={{ fontSize: 12, color: 'var(--color-danger)' }}>{t('pron.textBad')}</div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>{ok ? mic(clean) : <button className="btn btn-secondary" disabled><i className="ph ph-microphone" />{t('coach.practise')}</button>}</div>
      <div className="card-meta">{t('pron.examples')}</div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{EXAMPLES.map((e) => <button key={e} type="button" className="btn btn-ghost" data-example onClick={() => setText(e)} style={{ fontSize: 13 }}>{e}</button>)}</div>
    </div>
  )
}

export type { Key }

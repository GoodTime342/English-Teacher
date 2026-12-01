import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Backend } from '../backend'
import CoachModal from './CoachModal'
import { band } from './scoreBand'
import { useLoad } from '../ui/hooks'
import { Pending } from '../ui/Pending'
import { useI18n, type Key } from '../i18n'
import Req from '../ui/Req'
import PronounceButtons from '../audio/PronounceButtons'
import Segmented from '../ui/Segmented'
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
    return b ? <span data-best={b.best} title={t('coach.best', { n: b.best, tries: b.tries })} style={{ fontSize: 12, fontWeight: 600, padding: '2px 8px', borderRadius: 999, color: band(b.best), boxShadow: `inset 0 0 0 1.5px ${band(b.best)}` }}>{b.best}</span> : null
  }
  const mic = (target: string) => (
    <button type="button" className="btn btn-secondary" data-practise={target} aria-label={`${t('coach.practise')}: ${target}`} onClick={() => setPractising(target)} style={{ padding: '6px 12px' }}><i className="ph ph-microphone" />{t('coach.practise')}</button>
  )

  return (
    <div data-pronunciation style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div>
        <h6 style={{ color: 'var(--color-accent)', margin: '0 0 8px' }}>{t('pron.kicker')}</h6>
        <h1 style={{ margin: 0 }}>{t('pron.title')}</h1>
      </div>
      <Summary progress={progress.data} />
      <div style={{ alignSelf: 'flex-start' }}>
        <Segmented wrap label={t('pron.title')} value={tab} onChange={setTab} options={[{ value: 'mine', label: t('pron.tabMine') }, { value: 'sounds', label: t('pron.tabSounds') }, { value: 'basic', label: t('pron.tabBasic') }, { value: 'text', label: t('pron.tabText') }]} />
      </div>
      {tab === 'mine' && <MyWords backend={backend} badge={badge} mic={mic} />}
      {tab === 'sounds' && <Sounds backend={backend} lang={lang} badge={badge} mic={mic} />}
      {tab === 'basic' && <Basic backend={backend} badge={badge} mic={mic} />}
      {tab === 'text' && <OwnText mic={mic} />}
      {practising && <CoachModal backend={backend} target={practising} onClose={() => setPractising(null)} onScored={scored} />}
    </div>
  )
}

function Summary({ progress }: { progress: PronProgress | null }) {
  const { t } = useI18n()
  if (!progress || progress.items.length === 0) return <div className="card-meta" data-pron-summary>{t('pron.none')}</div>
  return (
    <div className="card elev-sm" data-pron-summary style={{ padding: 14, flexDirection: 'row', gap: 24, alignItems: 'center', flexWrap: 'wrap' }}>
      <div><div style={{ fontSize: 28, fontWeight: 500, color: band(progress.average ?? 0) }}>{progress.average}</div><div className="card-meta">{t('pron.average')}</div></div>
      <div><div style={{ fontSize: 28, fontWeight: 500 }}>{progress.items.length}</div><div className="card-meta">{t('pron.practised')}</div></div>
      <div><div style={{ fontSize: 28, fontWeight: 500 }}>{progress.items.reduce((n, i) => n + i.tries, 0)}</div><div className="card-meta">{t('pron.tries')}</div></div>
    </div>
  )
}

type Row = { badge: (s: string) => React.ReactNode; mic: (s: string) => React.ReactNode }

const row = (key: string, children: React.ReactNode) => (
  <div key={key} data-pron-row={key} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderBottom: '1px solid var(--color-divider)', flexWrap: 'wrap' }}>{children}</div>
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
      <input className="input" type="search" value={q} onChange={(e) => (setQ(e.target.value), setPage(1))} placeholder={t('pron.searchMine')} aria-label={t('pron.searchMine')} style={{ maxWidth: 320 }} />
      {words.length === 0 && <div className="card-meta">{t('pron.emptyMine')}</div>}
      <div className="card elev-sm" style={{ padding: '4px 16px', gap: 0 }}>
        {visible.map((w) => row(`${w.word}|${w.pos}`, <>
          <span style={{ fontSize: 16, minWidth: 110 }}>{w.word}</span>
          <span style={{ color: 'var(--color-accent-300)', minWidth: 90 }}>{ipa[w.word] ?? ''}</span>
          <span className="tag tag-neutral" title={levelTitle(w, t('level.estimated'), t('level.estimatedAi'))}>{levelText(w)}</span>
          <span style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>{badge(w.word)}{mic(w.word)}</span>
        </>))}
      </div>
      <Pagination page={current} total={words.length} size={size} onPage={setPage} onSize={(n) => (setSize(n), setPage(1))} />
    </div>
  )
}

function Sounds({ backend, lang, badge, mic }: { backend: Backend; lang: string } & Row) {
  const { t } = useI18n()
  const sounds = useLoad(() => backend.pronSounds())
  const [open, setOpen] = useState<PronSound | null>(null)
  if (!sounds.data) return <Pending error={sounds.error} reload={sounds.reload} />
  const group = (kind: 'vowel' | 'consonant') => (
    <div key={kind} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ fontSize: 13, fontWeight: 500 }}>{t(kind === 'vowel' ? 'pron.vowels' : 'pron.consonants')}</div>
      <div className="look-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(76px, 1fr))' }}>
        {sounds.data!.filter((s) => s.kind === kind).map((s) => (
          <button key={s.ipa} type="button" className="look-pick" data-sound={s.ipa} aria-pressed={open?.ipa === s.ipa} onClick={() => setOpen(open?.ipa === s.ipa ? null : s)}>
            <span style={{ fontSize: 24, fontFamily: 'var(--font-body)' }}>{s.ipa}</span>
            <span className="card-meta">{s.examples[0].word}</span>
          </button>
        ))}
      </div>
    </div>
  )
  return (
    <div data-pron-sounds style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {sounds.data.length === 0 && <div className="card-meta">{t('pron.needServer')}</div>}
      {group('vowel')}
      {group('consonant')}
      {open && (
        <div className="card elev-md" data-sound-detail={open.ipa} style={{ padding: 18, gap: 12 }}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'baseline' }}><span style={{ fontSize: 40, fontWeight: 500 }}>{open.ipa}</span><span className="card-meta">{t(open.kind === 'vowel' ? 'pron.vowel' : 'pron.consonant')}</span></div>
          <div style={{ fontSize: 14, lineHeight: 1.5 }}>{lang === 'vi' ? open.tip_vi : open.tip_en}</div>
          {open.examples.map((e) => row(e.word, <>
            <span style={{ fontSize: 18, minWidth: 90 }}>{e.word}</span>
            <span style={{ color: 'var(--color-accent-300)', minWidth: 90 }}>{e.ipa}</span>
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
          <span style={{ color: 'var(--color-accent-300)', minWidth: 110 }}>{w.ipa}</span>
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

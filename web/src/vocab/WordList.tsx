import { useMemo, useState } from 'react'
import RoundCheck, { PICK } from '../ui/RoundCheck'
import Pagination from '../ui/Pagination'
import { DEFAULT_PAGE_SIZE, clampPage, pageSlice } from '../ui/pageMath'
import { IMAGE_ERRORS } from '../pictures/imageErrors'
import { useI18n, type Key } from '../i18n'
import { imageProblem } from '../pictures/image'
import { englishUnder, meaningOf } from './meaning'
import PictureButton from '../pictures/PictureButton'
import PronounceButtons from '../audio/PronounceButtons'
import type { VocabWord } from '../types'
import { POS_LIST } from './wordForm'
import { levelText, levelTitle } from './levelText'
import { allTicked, toggle, toggleShown } from './wordSelect'
import './lists.css'

type Scope = 'all' | 'due' | 'new' | 'learning' | 'deep' | 'mine'
const DEEP = 6 // the top memory level (srs.ts)
/** Which filter a word belongs to (a word is in 'all', and in 'mine' when the learner added it). */
const inScope = (w: VocabWord, s: Scope) =>
  s === 'all' || (s === 'mine' ? !!w.custom : s === 'due' ? w.status === 'due_now' : s === 'new' ? w.status === 'new' : s === 'deep' ? (w.srs_level ?? 0) >= DEEP : w.status !== 'new' && (w.srs_level ?? 0) < DEEP)
const SCOPES: Scope[] = ['all', 'due', 'new', 'learning', 'deep', 'mine']
const SCOPE_KEY: Record<Scope, Key> = { all: 'list.all', due: 'wl.due', new: 'wl.new', learning: 'wl.learning', deep: 'wl.deep', mine: 'list.mine' }

/** Every word on the learner's list, with its part of speech, level, meaning and status. Search, or show only the ones they added. */
export default function WordList({ words, imagesEnabled, pictureSearch, onFind, onRemove, onRemoveMany, onPicture }: { words: VocabWord[]; imagesEnabled: boolean; pictureSearch: boolean; onFind: (w: VocabWord) => void; onRemove: (w: VocabWord) => void; onRemoveMany: (ws: VocabWord[]) => Promise<boolean>; onPicture: (w: VocabWord, file: File | null) => Promise<void> }) {
  const { t, locale } = useI18n()
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<Scope>('all')
  const [busyId, setBusyId] = useState<number | null>(null) // the word whose picture is being changed
  const [problem, setProblem] = useState<string | null>(null)
  const [ticked, setTicked] = useState<ReadonlySet<number>>(new Set())
  const [removing, setRemoving] = useState(false)
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(DEFAULT_PAGE_SIZE)
  const [selecting, setSelecting] = useState(false) // picking many words at once: the round tick boxes show only then
  const stopSelecting = () => (setSelecting(false), setTicked(new Set()))
  const mine = words.filter((w) => w.custom)
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return words
      .filter((w) => inScope(w, scope))
      .filter((w) => !q || w.word.toLowerCase().includes(q) || w.definition.toLowerCase().includes(q) || (w.definition_vi ?? '').toLowerCase().includes(q))
      .sort((a, b) => a.word.localeCompare(b.word) || a.pos.localeCompare(b.pos))
  }, [words, query, scope])
  const current = clampPage(page, shown.length, size)
  const visible = useMemo(() => pageSlice(shown, current, size), [shown, current, size]) // the words of this page
  const shownIds = visible.map((w) => w.id) // "select all" picks the words on this page; picks stay when the page is turned
  const chosen = useMemo(() => words.filter((w) => ticked.has(w.id)), [words, ticked]) // ticks of words that are gone (removed elsewhere) are not counted
  async function removeChosen() {
    setRemoving(true)
    try {
      if (await onRemoveMany(chosen)) setTicked(new Set())
    } finally {
      setRemoving(false)
    }
  }
  async function picture(w: VocabWord, file: File | null) {
    setBusyId(w.id)
    setProblem(null)
    try {
      await onPicture(w, file)
    } catch (err) {
      setProblem(t(IMAGE_ERRORS[imageProblem(err)]))
    } finally {
      setBusyId(null)
    }
  }
  const pos = (p: string) => ((POS_LIST as readonly string[]).includes(p) ? t(`pos.${p}` as Key) : p)
  const rel = useMemo(() => new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }), [locale])
  const [now] = useState(() => Date.now()) // when the list was opened: "in 3 days" does not need to tick
  /** When a word that is not due yet comes back: "tomorrow", "in 3 days". */
  const nextIn = (w: VocabWord) => {
    if (!w.due_at || w.status === 'new' || w.status === 'due_now') return null
    const at = new Date(/(Z|[+-]\d\d:?\d\d)$/i.test(w.due_at) ? w.due_at : `${w.due_at}Z`).getTime()
    if (Number.isNaN(at)) return null
    const hours = (at - now) / 3600000
    return hours < 20 ? rel.format(Math.max(1, Math.round(hours)), 'hour') : rel.format(Math.round(hours / 24), 'day')
  }

  return (
    <div data-word-list className="wl">
      <div className="wl-bar">
        <label className="search">
          <i className="ph ph-magnifying-glass" aria-hidden />
          <input type="search" aria-label={t('list.search')} placeholder={t('list.search')} value={query} onChange={(e) => (setQuery(e.target.value), setPage(1))} />
        </label>
        {words.length > 0 && (
          <button type="button" className={`btn wl-select ${selecting ? 'btn-primary' : 'btn-secondary'}`} data-select-mode aria-pressed={selecting} onClick={() => (selecting ? stopSelecting() : setSelecting(true))} style={selecting ? { background: PICK, borderColor: PICK } : undefined}>
            <i className={`ph ${selecting ? 'ph-check' : 'ph-check-circle'}`} />{t(selecting ? 'list.selectDone' : 'list.select')}
          </button>
        )}
      </div>
      <div className="pills wl-filters" role="group" aria-label={t('vocab.tabList')}>
        {SCOPES.map((s) => {
          const n = s === 'mine' ? mine.length : words.filter((w) => inScope(w, s)).length
          if (n === 0 && s !== 'all' && s !== 'mine' && scope !== s) return null // a filter with nothing in it stays out of the way
          const label = t(SCOPE_KEY[s], { n })
          const name = label.replace(/\s*\(\d+\)$/, '')
          return <button key={s} type="button" className="pill" data-scope={s} aria-pressed={scope === s} onClick={() => (setScope(s), setPage(1))}>{name}<span className="wl-n">{n}</span></button>
        })}
      </div>
      {selecting && shown.length > 0 && (
        <div data-bulk className="wl-bulk">
          <label style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 14, cursor: 'pointer', fontWeight: 600 }}>
            <RoundCheck data-select-shown checked={allTicked(shownIds, ticked)} onChange={() => setTicked(toggleShown(shownIds, ticked))} label={t('list.selectShown', { n: visible.length })} />
            {t('list.selectShown', { n: visible.length })}
          </label>
          {chosen.length > 0 && (
            <>
              <span data-selected-count={chosen.length} className="card-meta" role="status">{t('list.selected', { n: chosen.length })}</span>
              <button className="btn btn-secondary" data-remove-selected disabled={removing} onClick={removeChosen} style={{ color: 'var(--color-danger)' }}><i className="ph ph-trash" />{t('list.deleteSelected', { n: chosen.length })}</button>
              <button className="btn btn-ghost" data-clear-selected onClick={() => setTicked(new Set())}>{t('list.clear')}</button>
            </>
          )}
        </div>
      )}
      {problem && <div role="alert" data-picture-error style={{ fontSize: 13, color: 'var(--color-danger)' }}>{problem}</div>}
      <div className="wl-card">
        {shown.length === 0 && <div data-empty className="empty" style={{ padding: '18px 18px' }}>{t(scope === 'mine' && !query ? 'list.emptyMine' : 'list.empty')}</div>}
        {visible.map((w) => {
          const lv = w.srs_level ?? 0
          const when = nextIn(w)
          return (
            <div
              key={w.id} data-word-row={w.word} className="wl-row" data-picking={selecting} data-ticked={selecting && ticked.has(w.id)}
              onClick={selecting ? (e) => { if (!(e.target as HTMLElement).closest('button, a, input, label')) setTicked(toggle(ticked, w.id)) } : undefined}
            >
              {selecting && <RoundCheck data-select-word={w.word} checked={ticked.has(w.id)} onChange={() => setTicked(toggle(ticked, w.id))} label={t('list.selectWord', { word: w.word })} />}
              {w.image && <img data-word-image className="wl-img" src={w.image} alt={t('vocab.imageAlt', { word: w.word })} loading="lazy" referrerPolicy="no-referrer" width={56} height={56} />}
              <div className="wl-main">
                <div data-word-head className="wl-head">
                  <span className="wl-word">{w.word}</span>
                  {w.custom && <span className="tag tag-neutral" data-mine>{t('vocab.mine')}</span>}
                  {w.pos && <span data-pos className="wl-meta"><i>{pos(w.pos)}</i></span>}
                  <span className="wl-level" title={levelTitle(w, t('level.estimated'), t('level.estimatedAi'))}>{levelText(w)}</span>
                  <PronounceButtons word={w.word} />
                </div>
                {meaningOf(w) && <div className="wl-mean">{meaningOf(w)}</div>}
                {englishUnder(w) && <div className="wl-en">{englishUnder(w)}</div>}
                {w.example && <div className="wl-ex">“{w.example}”</div>}
                {w.image && w.image_credit && <div className="card-meta" data-image-credit style={{ overflowWrap: 'anywhere' }}>{t('pic.credit', { credit: w.image_credit })}</div>}
              </div>
              <div className="wl-side">
                <span className="wl-mem" data-word-srs={lv} data-deep={lv >= DEEP} role="img" aria-label={`${t('wl.memory', { n: lv })}: ${t(`srs.l${lv}` as Key)}`} title={`${t('srs.lv', { n: lv })} · ${t(`srs.l${lv}` as Key)}`}>
                  {Array.from({ length: DEEP }, (_, i) => <span key={i} data-on={i < lv} />)}
                </span>
                <span className="wl-due" data-status={w.status}>
                  {t(`vocab.${w.status}` as Key)}
                  {when && <small data-next-review>{t('wl.next', { when })}</small>}
                </span>
                <div className="wl-acts">
                  {pictureSearch && (!w.image || w.image_auto) && <button className="btn btn-ghost" data-find-picture aria-label={`${t(w.image ? 'pic.another' : 'pic.find')}: ${w.word}`} title={t(w.image ? 'pic.another' : 'pic.find')} onClick={() => onFind(w)}><i className="ph ph-image-square" /></button>}
                  {w.image_auto && !w.custom && imagesEnabled && <button className="btn btn-ghost" data-picture-remove aria-label={`${t('vocab.imageRemove')}: ${w.word}`} title={t('vocab.imageRemove')} disabled={busyId === w.id} onClick={() => picture(w, null)}><i className="ph ph-image-broken" /></button>}
                  {w.custom && imagesEnabled && (
                    <>
                      <PictureButton busy={busyId === w.id} ariaLabel={t(w.image ? 'vocab.imageChange' : 'vocab.imageChoose')} onFile={(f) => picture(w, f)}><i className="ph ph-image" /></PictureButton>
                      {w.image && <button className="btn btn-ghost" data-picture-remove aria-label={t('vocab.imageRemove')} title={t('vocab.imageRemove')} disabled={busyId === w.id} onClick={() => picture(w, null)}><i className="ph ph-image-broken" /></button>}
                    </>
                  )}
                  <button className="btn btn-ghost" data-remove-word aria-label={t('vocab.remove', { word: w.word })} title={t('vocab.remove', { word: w.word })} onClick={() => onRemove(w)}><i className="ph ph-trash" /></button>
                </div>
              </div>
            </div>
          )
        })}
      </div>
      <Pagination page={current} total={shown.length} size={size} onPage={setPage} onSize={(n) => (setSize(n), setPage(1))} />
    </div>
  )
}

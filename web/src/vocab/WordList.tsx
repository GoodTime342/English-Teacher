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
import Segmented from '../ui/Segmented'
import type { VocabWord } from '../types'
import { POS_LIST } from './wordForm'
import { levelText, levelTitle } from './levelText'
import { allTicked, toggle, toggleShown } from './wordSelect'

/** Every word on the learner's list, with its part of speech, level, meaning and status. Search, or show only the ones they added. */
export default function WordList({ words, imagesEnabled, pictureSearch, onFind, onRemove, onRemoveMany, onPicture }: { words: VocabWord[]; imagesEnabled: boolean; pictureSearch: boolean; onFind: (w: VocabWord) => void; onRemove: (w: VocabWord) => void; onRemoveMany: (ws: VocabWord[]) => Promise<boolean>; onPicture: (w: VocabWord, file: File | null) => Promise<void> }) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<'all' | 'mine'>('all')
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
    return (scope === 'mine' ? mine : words)
      .filter((w) => !q || w.word.toLowerCase().includes(q) || w.definition.toLowerCase().includes(q) || (w.definition_vi ?? '').toLowerCase().includes(q))
      .sort((a, b) => a.word.localeCompare(b.word) || a.pos.localeCompare(b.pos))
  }, [words, mine, query, scope])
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

  return (
    <div data-word-list style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <input className="input" type="search" aria-label={t('list.search')} placeholder={t('list.search')} value={query} onChange={(e) => (setQuery(e.target.value), setPage(1))} style={{ flex: '1 1 200px', maxWidth: 320 }} />
        <Segmented label={t('vocab.tabList')} value={scope} onChange={(v) => (setScope(v), setPage(1))} options={[{ value: 'all', label: t('list.all', { n: words.length }) }, { value: 'mine', label: t('list.mine', { n: mine.length }) }]} />
        {words.length > 0 && (
          <button type="button" className={`btn ${selecting ? 'btn-primary' : 'btn-secondary'}`} data-select-mode aria-pressed={selecting} onClick={() => (selecting ? stopSelecting() : setSelecting(true))} style={{ marginLeft: 'auto', ...(selecting ? { background: PICK, borderColor: PICK } : {}) }}>
            <i className={`ph ${selecting ? 'ph-check' : 'ph-check-circle'}`} />{t(selecting ? 'list.selectDone' : 'list.select')}
          </button>
        )}
      </div>
      {selecting && shown.length > 0 && (
        <div data-bulk style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <label style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 14, cursor: 'pointer' }}>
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
      <div className="card elev-sm" style={{ padding: '4px 16px', gap: 0 }}>
        {shown.length === 0 && <div data-empty style={{ padding: '14px 0', color: 'var(--color-neutral-400)' }}>{t(scope === 'mine' && !query ? 'list.emptyMine' : 'list.empty')}</div>}
        {visible.map((w) => (
          <div
            key={w.id} data-word-row={w.word}
            onClick={selecting ? (e) => { if (!(e.target as HTMLElement).closest('button, a, input, label')) setTicked(toggle(ticked, w.id)) } : undefined}
            style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-start', justifyContent: 'space-between', padding: '12px 0', borderBottom: '1px solid var(--color-divider)', cursor: selecting ? 'pointer' : undefined, background: selecting && ticked.has(w.id) ? `color-mix(in srgb, ${PICK} 10%, transparent)` : undefined }}
          >
            {selecting && <span style={{ marginTop: 2 }}><RoundCheck data-select-word={w.word} checked={ticked.has(w.id)} onChange={() => setTicked(toggle(ticked, w.id))} label={t('list.selectWord', { word: w.word })} /></span>}
            {w.image && <img data-word-image src={w.image} alt={t('vocab.imageAlt', { word: w.word })} loading="lazy" referrerPolicy="no-referrer" width={64} height={64} style={{ width: 64, height: 64, objectFit: 'contain', background: '#fff', padding: 3, borderRadius: 12, flexShrink: 0 }} />}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, flex: '1 1 160px' }}>
              <div data-word-head style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 132px) 88px 40px auto', justifyContent: 'start', gap: 8, alignItems: 'center' }}>
                <span style={{ fontSize: 16, fontWeight: 500, overflowWrap: 'anywhere' }}>{w.word}{w.custom && <span className="tag tag-neutral" data-mine style={{ marginLeft: 8, verticalAlign: 'middle' }}>{t('vocab.mine')}</span>}</span>
                <span data-pos style={{ fontSize: 12, fontStyle: 'italic', color: 'var(--color-neutral-400)' }}>{w.pos ? pos(w.pos) : ''}</span>
                <span className="tag tag-neutral" style={{ justifySelf: 'start' }} title={levelTitle(w, t('level.estimated'), t('level.estimatedAi'))}>{levelText(w)}</span>
                <PronounceButtons word={w.word} />
              </div>
              {meaningOf(w) && <div style={{ fontSize: 13, overflowWrap: 'anywhere' }}>{meaningOf(w)}</div>}
              {englishUnder(w) && <div style={{ fontSize: 12, color: 'var(--color-neutral-400)', overflowWrap: 'anywhere' }}>{englishUnder(w)}</div>}
              {w.example && <div style={{ fontSize: 12, color: 'var(--color-accent-300)', overflowWrap: 'anywhere' }}>“{w.example}”</div>}
              {w.image && w.image_credit && <div className="card-meta" data-image-credit style={{ overflowWrap: 'anywhere' }}>{t('pic.credit', { credit: w.image_credit })}</div>}
            </div>
            <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexShrink: 0, marginLeft: 'auto' }}>
              <span data-word-srs={w.srs_level ?? 0} title={t(`srs.l${w.srs_level ?? 0}` as Key)} className="tag tag-neutral" style={{ fontSize: 11, minWidth: 52, justifyContent: 'center', textAlign: 'center' }}>{t('srs.lv', { n: w.srs_level ?? 0 })}</span>
              <span style={{ fontSize: 12, minWidth: 84, color: w.status === 'learned' ? 'var(--color-accent-300)' : 'var(--color-neutral-400)' }}>{t(`vocab.${w.status}` as Key)}</span>
              {pictureSearch && (!w.image || w.image_auto) && <button className="btn btn-secondary" data-find-picture aria-label={`${t(w.image ? 'pic.another' : 'pic.find')}: ${w.word}`} onClick={() => onFind(w)}><i className="ph ph-magnifying-glass" />{t(w.image ? 'pic.another' : 'pic.find')}</button>}
              {w.image_auto && !w.custom && imagesEnabled && <button className="btn btn-ghost" data-picture-remove aria-label={`${t('vocab.imageRemove')}: ${w.word}`} disabled={busyId === w.id} onClick={() => picture(w, null)}><i className="ph ph-image-broken" /></button>}
              {w.custom && imagesEnabled && (
                <>
                  <PictureButton busy={busyId === w.id} ariaLabel={t(w.image ? 'vocab.imageChange' : 'vocab.imageChoose')} onFile={(f) => picture(w, f)}><i className="ph ph-image" /></PictureButton>
                  {w.image && <button className="btn btn-ghost" data-picture-remove aria-label={t('vocab.imageRemove')} disabled={busyId === w.id} onClick={() => picture(w, null)}><i className="ph ph-image-broken" /></button>}
                </>
              )}
              <button className="btn btn-ghost" data-remove-word aria-label={t('vocab.remove', { word: w.word })} onClick={() => onRemove(w)}><i className="ph ph-trash" /></button>
            </div>
          </div>
        ))}
      </div>
      <Pagination page={current} total={shown.length} size={size} onPage={setPage} onSize={(n) => (setSize(n), setPage(1))} />
    </div>
  )
}

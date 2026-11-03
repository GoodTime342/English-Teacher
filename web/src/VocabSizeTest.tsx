import { useState } from 'react'
import type { Backend } from './backend'
import { useLoad, Pending } from './hooks'
import { useI18n, type Key } from './i18n'
import { meaningOf } from './meaning'
import type { DictionaryWord, VocabTestDone, VocabTestInfo, VocabTestResult } from './types'
import { columnsOf, markerAt, sizeText, toAnswers, type TestWord } from './vocabTest'
import { levelText } from './levelText'

const A = 'var(--color-accent)'
const TOP = 20000 // the end of the word list the test draws from
type Step = { kind: 'intro' } | { kind: 'one'; words: TestWord[] } | { kind: 'two'; first: TestWord[]; words: TestWord[] } | { kind: 'done'; done: VocabTestDone }

/** A word to tick: a button that shows a check when it is ticked. */
function Chip({ word, on, onToggle }: { word: string; on: boolean; onToggle: () => void }) {
  return (
    <button type="button" data-vt-word={word} aria-pressed={on} onClick={onToggle} style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', textAlign: 'left', cursor: 'pointer', padding: '8px 12px', borderRadius: 12, border: 0, font: '500 15px var(--font-body)', color: on ? A : 'inherit', background: 'transparent', boxShadow: on ? 'inset 0 0 0 1.5px var(--color-accent)' : 'inset 0 0 0 1px var(--color-divider)' }}>
      <i className={`ph ${on ? 'ph-check-square' : 'ph-square'}`} style={{ fontSize: 20, flex: 'none', color: on ? A : 'var(--color-neutral-400)' }} />
      <span style={{ overflowWrap: 'anywhere' }}>{word}</span>
    </button>
  )
}

/** The level bar, A1 to C2, with a marker at the learner's size. */
function Scale({ info, size, level }: { info: VocabTestInfo; size: number; level: string }) {
  const { t } = useI18n()
  const at = markerAt(size, info.levels, TOP)
  return (
    <div data-vt-scale role="img" aria-label={t('vtest.scale')} style={{ position: 'relative', paddingTop: 12 }}>
      <span aria-hidden style={{ position: 'absolute', top: 0, left: `${at}%`, transform: 'translateX(-50%)', width: 0, height: 0, borderLeft: '7px solid transparent', borderRight: '7px solid transparent', borderTop: `10px solid ${A}` }} />
      <div style={{ display: 'flex', gap: 3 }}>
        {info.levels.map((l) => {
          const here = l.level === level
          return <div key={l.level} data-here={here} style={{ flex: 1, textAlign: 'center', padding: '6px 0', borderRadius: 8, fontSize: 13, fontWeight: 600, color: here ? '#fff' : 'inherit', background: here ? A : 'transparent', boxShadow: here ? 'none' : 'inset 0 0 0 1px var(--color-divider)' }}>{l.level}</div>
        })}
      </div>
    </div>
  )
}

function Result({ info, done, onAgain, go, backend }: { info: VocabTestInfo; done: VocabTestDone; onAgain: () => void; go: (to: 'path') => void; backend: Backend }) {
  const { t, locale } = useI18n()
  const r = done.result
  const [added, setAdded] = useState<ReadonlySet<number>>(new Set())
  const add = async (w: DictionaryWord) => {
    try {
      await backend.addDictionaryWord(w.id)
      setAdded((s) => new Set(s).add(w.id))
    } catch { /* the word stays addable: the learner can press again */ }
  }
  return (
    <div data-vt-result style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card elev-sm" style={{ padding: 24, gap: 14, alignItems: 'center', textAlign: 'center' }}>
        <div className="card-meta">{t('vtest.kicker')}</div>
        <div data-vt-size style={{ fontSize: 40, fontWeight: 500, lineHeight: 1.1 }}>{t('vtest.size', { n: sizeText(r.size, done.capped, locale) })}</div>
        <div className="card-meta" data-vt-range>{t('vtest.range', { low: sizeText(r.low, false, locale), high: sizeText(r.high, done.capped, locale) })}</div>
        <div data-vt-level style={{ fontSize: 17, fontWeight: 500, color: A }}>{t('vtest.level', { level: r.level, name: t(`level.${r.level}` as Key) })}</div>
        <div style={{ width: '100%', maxWidth: 520 }}><Scale info={info} size={r.size} level={r.level} /></div>
        {done.capped && <p className="card-meta" style={{ margin: 0 }}>{t('vtest.capped')}</p>}
        {r.quick && <p role="status" data-vt-quick-note style={{ margin: 0, fontSize: 13, color: A }}>{t('vtest.quickNote')}</p>}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
          <button type="button" className="btn btn-primary" data-vt-path onClick={() => go('path')}><i className="ph ph-path" />{t('vtest.path')}</button>
          <button type="button" className="btn btn-secondary" data-vt-again onClick={onAgain}>{t('vtest.again')}</button>
        </div>
        <p className="card-meta" style={{ margin: 0, maxWidth: 520 }}>{t('vtest.note')}</p>
      </div>
      {done.learn.length > 0 && (
        <div className="card elev-sm" data-vt-learn style={{ padding: 20, gap: 4 }}>
          <div style={{ fontSize: 17, fontWeight: 500 }}>{t('vtest.learnTitle')}</div>
          <p className="card-meta" style={{ margin: '0 0 6px' }}>{t('vtest.learnHelp')}</p>
          {done.learn.map((w) => {
            const mine = w.in_my_list || added.has(w.id)
            return (
              <div key={w.id} data-vt-learn-word={w.word} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0', borderTop: '1px solid var(--color-divider)' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 500 }}>{w.word} <span className="card-meta">{w.pos}{w.level ? ` · ${levelText(w)}` : ''}</span></div>
                  <div className="card-meta" style={{ overflowWrap: 'anywhere' }}>{meaningOf(w)}</div>
                </div>
                <button type="button" className={`btn ${mine ? 'btn-ghost' : 'btn-secondary'}`} data-vt-add={w.word} disabled={mine} onClick={() => add(w)} style={{ padding: '4px 14px', flex: 'none' }}>{mine ? <><i className="ph ph-check" /> {t('vtest.added')}</> : <><i className="ph ph-plus" /> {t('vtest.add')}</>}</button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function Past({ results, locale, t }: { results: VocabTestResult[]; locale: string; t: ReturnType<typeof useI18n>['t'] }) {
  return (
    <div className="card elev-sm" data-vt-history style={{ padding: 16, gap: 4 }}>
      <div style={{ fontSize: 14, fontWeight: 500 }}>{t('vtest.history')}</div>
      {results.map((r) => (
        <div key={r.id} style={{ display: 'flex', gap: 12, padding: '6px 0', borderTop: '1px solid var(--color-divider)', fontSize: 14 }}>
          <span className="card-meta" style={{ flex: 1 }}>{new Date(r.taken_at).toLocaleDateString(locale)}</span>
          {r.quick && <span className="card-meta" data-vt-quick-tag>{t('vtest.quickTag')}</span>}
          <span>{t('vtest.words', { n: sizeText(r.size, false, locale) })}</span>
          <span style={{ fontWeight: 600, width: 28, textAlign: 'right' }}>{r.level}</span>
        </div>
      ))}
    </div>
  )
}

/** The two-step vocabulary test and its result. */
export default function VocabTest({ backend, go }: { backend: Backend; go: (to: 'path') => void }) {
  const { t, locale } = useI18n()
  const info = useLoad(() => backend.vocabTestInfo())
  const [step, setStep] = useState<Step>({ kind: 'intro' })
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [quick, setQuick] = useState(false) // the short test, chosen on the intro

  const toggle = (w: string) => setTicked((s) => { const n = new Set(s); n.has(w) ? n.delete(w) : n.add(w); return n })
  const run = async (job: () => Promise<void>) => {
    setBusy(true)
    setError(false)
    try {
      await job()
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  const start = (short: boolean) => run(async () => {
    const { words } = await backend.vocabTestStart(short)
    setQuick(short)
    setTicked(new Set())
    setStep({ kind: 'one', words })
    window.scrollTo?.({ top: 0 })
  })
  const next = (first: TestWord[]) => run(async () => {
    const { words } = await backend.vocabTestNext(toAnswers(first, ticked), quick)
    setStep({ kind: 'two', first, words })
    window.scrollTo?.({ top: 0 })
  })
  const finish = (first: TestWord[], second: TestWord[]) => run(async () => {
    const answers = toAnswers([...first, ...second], ticked)
    const done = await backend.vocabTestFinish(answers, quick)
    info.reload()
    setStep({ kind: 'done', done })
    window.scrollTo?.({ top: 0 })
  })

  if (!info.data) return <Pending error={info.error} reload={info.reload} />
  const data = info.data
  const last = data.results[0]

  if (step.kind === 'done') return <Result info={data} done={step.done} onAgain={() => setStep({ kind: 'intro' })} go={go} backend={backend} />

  if (step.kind === 'one' || step.kind === 'two') {
    const first = step.kind === 'one' ? step.words : step.first
    const words = step.words
    const cols = columnsOf(words, step.kind === 'one' || quick ? 2 : 4)
    return (
      <div data-vt-step={step.kind === 'one' ? 1 : 2} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div>
          <div className="card-meta" style={{ fontWeight: 600 }}>{t(step.kind === 'one' ? 'vtest.step1' : 'vtest.step2')}{quick ? ` · ${t('vtest.quickTag')}` : ''}</div>
          <p style={{ margin: '4px 0 0', maxWidth: 560 }}>{t(step.kind === 'one' ? 'vtest.help1' : 'vtest.help2')}</p>
        </div>
        <div className="card elev-sm" style={{ padding: 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fit, minmax(${step.kind === 'one' ? 150 : 140}px, 1fr))`, gap: 20 }}>
            {cols.map((c, i) => (
              <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {c.map((w) => <Chip key={w.word} word={w.word} on={ticked.has(w.word)} onToggle={() => toggle(w.word)} />)}
              </div>
            ))}
          </div>
        </div>
        {error && <div role="alert" data-vt-error style={{ color: 'var(--color-danger)', fontSize: 13 }}>{t('vtest.err')}</div>}
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary" data-vt-next disabled={busy} onClick={() => (step.kind === 'one' ? next(first) : finish(first, words))}>
            {busy ? t('vtest.wait') : t(step.kind === 'one' ? 'vtest.next' : 'vtest.finish')}
          </button>
          <span className="card-meta" data-vt-count>{t('vtest.ticked', { n: ticked.size })}</span>
        </div>
      </div>
    )
  }

  return (
    <div data-vt-intro style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card elev-sm" style={{ padding: 24, gap: 14 }}>
        <div style={{ fontSize: 24, fontWeight: 500 }}>{t('vtest.title')}</div>
        <p style={{ margin: 0, maxWidth: 560 }}>{t('vtest.intro')}</p>
        <ul style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {(['vtest.how1', 'vtest.how2', 'vtest.how3'] as const).map((k) => <li key={k}>{t(k)}</li>)}
        </ul>
        {!data.available ? <p className="card-meta" data-vt-unavailable style={{ margin: 0 }}>{t('vtest.unavailable')}</p> : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start' }}>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-primary" data-vt-start disabled={busy} onClick={() => start(false)}><i className="ph ph-play" />{busy ? t('vtest.wait') : t(last ? 'vtest.again' : 'vtest.start')}</button>
              <button type="button" className="btn btn-secondary" data-vt-quick disabled={busy} onClick={() => start(true)}><i className="ph ph-lightning" />{t('vtest.quick')}</button>
            </div>
            <p className="card-meta" style={{ margin: 0, maxWidth: 560 }}>{t('vtest.quickHelp')}</p>
          </div>
        )}
        {error && <div role="alert" data-vt-error style={{ color: 'var(--color-danger)', fontSize: 13 }}>{t('vtest.err')}</div>}
      </div>
      {last && (
        <div className="card elev-sm" data-vt-last style={{ padding: 20, gap: 8 }}>
          <div className="card-meta">{t('vtest.last')}</div>
          <div style={{ fontSize: 26, fontWeight: 500 }}>{t('vtest.size', { n: sizeText(last.size, false, locale) })} <span style={{ color: A }}>· {last.level}</span></div>
          <div style={{ maxWidth: 520 }}><Scale info={data} size={last.size} level={last.level} /></div>
        </div>
      )}
      {data.results.length > 1 && <Past results={data.results.slice(1)} locale={locale} t={t} />}
    </div>
  )
}

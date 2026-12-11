import { useState } from 'react'
import type { Backend } from '../backend'
import { useLoad } from '../ui/hooks'
import { Pending } from '../ui/Pending'
import { useI18n, type Key } from '../i18n'
import { meaningOf } from './meaning'
import type { DictionaryWord, VocabTestDone, VocabTestInfo, VocabTestResult } from '../types'
import { markerAt, sizeText, toAnswers, type TestWord } from './vocabTest'
import { levelText } from './levelText'
import './lists.css'

const TOP = 20000 // the end of the word list the test draws from
type Step = { kind: 'intro' } | { kind: 'one'; words: TestWord[] } | { kind: 'two'; first: TestWord[]; words: TestWord[] } | { kind: 'done'; done: VocabTestDone }

/** A word to tick: a tile that turns green with a check when it is ticked. */
function Chip({ word, on, onToggle }: { word: string; on: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="vt-chip" data-vt-word={word} aria-pressed={on} onClick={onToggle}>
      <span>{word}</span>
      <i aria-hidden>{on ? '✓' : ''}</i>
    </button>
  )
}

const short = (n: number) => (n >= 1000 ? `${Math.round(n / 100) / 10}k` : String(n))

/** The level bands, A1 to C2, each with its range of words, and a marker at the learner's size. */
function Scale({ info, size, level }: { info: VocabTestInfo; size: number; level: string }) {
  const { t } = useI18n()
  const at = markerAt(size, info.levels, TOP)
  const here = info.levels.findIndex((l) => l.level === level)
  return (
    <div data-vt-scale className="vt-bands" role="img" aria-label={t('vtest.scale')} style={{ gridTemplateColumns: `repeat(${info.levels.length || 1}, minmax(0, 1fr))` }}>
      <span aria-hidden className="vt-marker" style={{ left: `${at}%` }} />
      {info.levels.map((l, i) => {
        const next = info.levels[i + 1]
        return (
          <div key={l.level} className="vt-band" data-here={i === here} data-past={i < here}>
            <b>{l.level}</b>
            <span>{next ? `${short(l.from)}–${short(next.from)}` : `${short(l.from)}+`}</span>
          </div>
        )
      })}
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
  const next = info.levels[info.levels.findIndex((l) => l.level === r.level) + 1]
  return (
    <div data-vt-result className="vt">
      <header className="page-head">
        <div className="kicker">{t('vt2.kicker')}</div>
        <h1>{t('vtest.kicker')}</h1>
      </header>
      <div className="vt-result">
        <section className="vt-score" aria-label={t('vtest.kicker')}>
          <div data-vt-size className="vt-size">{t('vtest.size', { n: sizeText(r.size, done.capped, locale) })}</div>
          <div className="card-meta" data-vt-range>{t('vtest.range', { low: sizeText(r.low, false, locale), high: sizeText(r.high, done.capped, locale) })}</div>
          <Scale info={info} size={r.size} level={r.level} />
          <div>
            <div data-vt-level className="vt-level">{t('vtest.level', { level: r.level, name: t(`level.${r.level}` as Key) })}</div>
            {next && !done.capped && next.from > r.size && <div className="card-meta" data-vt-to-next>{t('vt2.toNext', { n: sizeText(next.from - r.size, false, locale), level: next.level })}</div>}
          </div>
          {done.capped && <p className="card-meta" style={{ margin: 0 }}>{t('vtest.capped')}</p>}
          {r.quick && <p role="status" data-vt-quick-note className="chip warn" style={{ margin: 0, alignSelf: 'flex-start' }}>{t('vtest.quickNote')}</p>}
          <div className="vt-acts">
            <button type="button" className="btn btn-primary btn-lg" data-vt-path onClick={() => go('path')}><i className="ph ph-path" />{t('vtest.path')}</button>
            <button type="button" className="btn btn-secondary btn-lg" data-vt-again onClick={onAgain}>{t('vtest.again')}</button>
          </div>
        </section>
        {done.learn.length > 0 && (
          <section className="vt-learn" data-vt-learn aria-label={t('vtest.learnTitle')}>
            <div className="section-head"><h3>{t('vtest.learnTitle')}</h3></div>
            <p className="card-meta" style={{ margin: '0 0 6px' }}>{t('vtest.learnHelp')}</p>
            {done.learn.map((w) => {
              const mine = w.in_my_list || added.has(w.id)
              return (
                <div key={w.id} data-vt-learn-word={w.word} className="vt-learn-row">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700 }}>{w.word} <span className="card-meta" style={{ fontWeight: 500 }}>{w.pos}{w.level ? ` · ${levelText(w)}` : ''}</span></div>
                    <div className="card-meta" style={{ overflowWrap: 'anywhere' }}>{meaningOf(w)}</div>
                  </div>
                  <button type="button" className={`btn btn-sm ${mine ? 'btn-ghost' : 'btn-secondary'}`} data-vt-add={w.word} disabled={mine} onClick={() => add(w)} style={{ flex: 'none' }}>{mine ? <><i className="ph ph-check" /> {t('vtest.added')}</> : <><i className="ph ph-plus" /> {t('vtest.add')}</>}</button>
                </div>
              )
            })}
          </section>
        )}
      </div>
    </div>
  )
}

function Past({ results, locale, t }: { results: VocabTestResult[]; locale: string; t: ReturnType<typeof useI18n>['t'] }) {
  return (
    <section className="vt-panel vt-past" data-vt-history>
      <div className="section-head"><h3>{t('vtest.history')}</h3></div>
      {results.map((r) => (
        <div key={r.id} className="vt-past-row">
          <span className="card-meta" style={{ flex: 1 }}>{new Date(r.taken_at).toLocaleDateString(locale)}</span>
          {r.quick && <span className="chip" data-vt-quick-tag style={{ padding: '2px 10px', fontSize: 12 }}>{t('vtest.quickTag')}</span>}
          <span>{t('vtest.words', { n: sizeText(r.size, false, locale) })}</span>
          <span className="wl-level" style={{ minWidth: 32, textAlign: 'center' }}>{r.level}</span>
        </div>
      ))}
    </section>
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

  const toggle = (w: string) => setTicked((s) => { const n = new Set(s); if (n.has(w)) n.delete(w); else n.add(w); return n })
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
    const pct = step.kind === 'one' ? 50 : 100
    return (
      <div data-vt-step={step.kind === 'one' ? 1 : 2} className="vt">
        <header className="page-head">
          <div className="kicker">{t('vt2.kicker')} · {t(step.kind === 'one' ? 'vtest.step1' : 'vtest.step2')}{quick ? ` · ${t('vtest.quickTag')}` : ''}</div>
          <h1>{t('vt2.tick')}</h1>
        </header>
        <div className="bar" role="progressbar" aria-label={t('vt2.progress')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><span style={{ width: `${pct}%` }} /></div>
        <p style={{ margin: 0, maxWidth: 620, color: 'var(--color-text-2)' }}>{t(step.kind === 'one' ? 'vtest.help1' : 'vtest.help2')}</p>
        <div className="vt-words">
          {words.map((w) => <Chip key={w.word} word={w.word} on={ticked.has(w.word)} onToggle={() => toggle(w.word)} />)}
        </div>
        {error && <div role="alert" data-vt-error style={{ color: 'var(--color-danger)', fontSize: 13 }}>{t('vtest.err')}</div>}
        <div className="vt-foot">
          <span data-vt-count style={{ fontWeight: 600 }}>{t('vtest.ticked', { n: ticked.size })}</span>
          <button type="button" className="btn btn-primary btn-lg" data-vt-next disabled={busy} onClick={() => (step.kind === 'one' ? next(first) : finish(first, words))}>
            {busy ? t('vtest.wait') : t(step.kind === 'one' ? 'vtest.next' : 'vtest.finish')}<i className="ph ph-arrow-right" />
          </button>
        </div>
      </div>
    )
  }

  return (
    <div data-vt-intro className="vt">
      <header className="page-head vt-intro-head">
        <div className="kicker">{t('vt2.kicker')}</div>
        <h1>{t('vtest.title')}</h1>
        <p>{t('vtest.intro')}</p>
      </header>
      <div className="vt-intro">
        <section className="vt-panel" aria-label={t('vt2.howTitle')}>
          <div className="section-head"><h3>{t('vt2.howTitle')}</h3></div>
          <ol className="vt-how">
            {(['vtest.how1', 'vtest.how2', 'vtest.how3'] as const).map((k, i) => <li key={k}><span>{i + 1}</span>{t(k)}</li>)}
          </ol>
          {!data.available ? <p className="card-meta" data-vt-unavailable style={{ margin: 0 }}>{t('vtest.unavailable')}</p> : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start', marginTop: 4 }}>
              <div className="vt-acts">
                <button type="button" className="btn btn-primary btn-lg" data-vt-start disabled={busy} onClick={() => start(false)}><i className="ph ph-play" />{busy ? t('vtest.wait') : t(last ? 'vtest.again' : 'vtest.start')}</button>
                <button type="button" className="btn btn-secondary btn-lg" data-vt-quick disabled={busy} onClick={() => start(true)}><i className="ph ph-lightning" />{t('vtest.quick')}</button>
              </div>
              <p className="card-meta" style={{ margin: 0, maxWidth: 560 }}>{t('vtest.quickHelp')}</p>
            </div>
          )}
          {error && <div role="alert" data-vt-error style={{ color: 'var(--color-danger)', fontSize: 13 }}>{t('vtest.err')}</div>}
        </section>
        {last && (
          <section className="vt-panel" data-vt-last aria-label={t('vtest.last')}>
            <div className="kicker">{t('vtest.last')}</div>
            <div className="vt-size" style={{ fontSize: 36 }}>{t('vtest.size', { n: sizeText(last.size, false, locale) })}</div>
            <div className="vt-level">{t('vtest.level', { level: last.level, name: t(`level.${last.level}` as Key) })}</div>
            <Scale info={data} size={last.size} level={last.level} />
          </section>
        )}
      </div>
      {data.results.length > 1 && <Past results={data.results.slice(1)} locale={locale} t={t} />}
    </div>
  )
}

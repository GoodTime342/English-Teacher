import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { VOCAB_CHANGED, type Backend } from '../backend'
import { useLatest, useLoad, useNow } from '../ui/hooks'
import { Pending } from '../ui/Pending'
import { NUDGE_TEST } from './nudgeLines'
import { useI18n, type Key } from '../i18n'
import LangSwitch from '../ui/LangSwitch'
import { BadgeGrid, StreakCard } from '../progress/Achievements'
import { useBadgeText } from '../progress/useBadgeText'
import { EmmaFace } from '../chat/Emma'
import Avatar from '../profile/Avatar'
import Ring from '../ui/Ring'
import { greetKey } from './greeting'
import { useBuddyWalk } from '../profile/useBuddyWalk'
import { setLookupFab, useLookupFab } from '../vocab/lookupFab'
import { PathToday, type PathGo } from '../progress/LearningPath'
import Quiz from '../vocab/Quiz'
import Segmented from '../ui/Segmented'
import DictionaryTab from '../vocab/DictionaryTab'
import { authConfig, type AuthConfig } from '../auth/auth'
import { scenarioArt } from './scenarioArt'
import EmailForm from '../auth/EmailForm'
import type { SignIn } from '../auth/auth'
import GoogleButton from '../auth/GoogleButton'
import ImageCredits from '../ui/ImageCredits'
import SourcesCredits from '../ui/SourcesCredits'
import PictureSearch from '../pictures/PictureSearch'
import WordList from '../vocab/WordList'
import { resizeImage } from '../pictures/image'
import { isMascot } from '../profile/mascots'
import SrsPlan from '../vocab/SrsPlan'
import { useWait } from '../vocab/useWait'
import ReviewCard from '../vocab/ReviewCard'
import { ReviewTop } from '../vocab/StudyTop'
import ReviewSettings from '../vocab/ReviewSettings'
import Learn from '../vocab/Learn'
import { packOf, subForPack, subOf, viewOf } from '../vocab/vocabRoute'
import VocabHome, { type VocabView } from '../vocab/VocabHome'
import { prefsOf, sessionQueue } from '../vocab/reviewQueue'
import type { Mode } from '../vocab/reviewQuestion'
import { outcome, type Grade } from '../vocab/srs'
import WordPacks from '../vocab/WordPacks'
import WordsPanel from '../vocab/WordsPanel'
import { useTheme } from '../ui/themeContext'
import { THEME_PREFS } from '../ui/theme'
import { VERSION } from '../version'
import LlmDot from '../ui/LlmDot'
import { PACES, sample, VOICE_SLOTS, availableSlots, setPace, setVoicePref, slotKey, speak, supported, getVoicePref, useEnglishVoices, useHostedSlots, DEFAULT_SLOT, type Pace, type VoiceSlot } from '../audio/speech'
import type { MockSession } from '../auth/session'
import { SessionReviewModal } from '../chat/PastSessions'
import { LEVELS, type Level, type Scenario, type SessionResult, type Settings as UserSettings, type User, type VocabWord } from '../types'
import { levelText, levelTitle } from '../vocab/levelText'

const stack: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 20 }

/** The colour band of a scenario card, by level: a tint and a deeper shape on it. */
const LEVEL_TINT: Record<string, [string, string]> = {
  A1: ['var(--color-warn-tint)', 'color-mix(in srgb, var(--color-warn) 35%, var(--color-warn-tint))'],
  A2: ['var(--color-ok-tint)', 'color-mix(in srgb, var(--color-ok) 30%, var(--color-ok-tint))'],
  B1: ['var(--color-accent-tint)', 'color-mix(in srgb, var(--color-accent) 30%, var(--color-accent-tint))'],
  B2: ['color-mix(in srgb, #7c9cc0 22%, var(--color-surface))', 'color-mix(in srgb, #7c9cc0 45%, var(--color-surface))'],
  C1: ['color-mix(in srgb, #a888b8 22%, var(--color-surface))', 'color-mix(in srgb, #a888b8 45%, var(--color-surface))'],
  C2: ['color-mix(in srgb, #a888b8 30%, var(--color-surface))', 'color-mix(in srgb, #a888b8 55%, var(--color-surface))'],
}

function ScenarioCard({ s, onStart }: { s: Scenario; onStart: (s: Scenario) => void }) {
  const { t, scenario } = useI18n()
  const shown = scenario(s)
  const [tint, shape] = LEVEL_TINT[s.level] ?? LEVEL_TINT.B1
  const art = scenarioArt(s.id)
  return (
    <button type="button" className="scen-card" data-scenario={s.id} onClick={() => onStart(s)}>
      <span className={art ? 'scen-band has-art' : 'scen-band'} style={{ position: 'relative', height: 96, background: tint, overflow: 'hidden', ...art }}>
        {!art && <svg width="100%" height="96" viewBox="0 0 240 96" preserveAspectRatio="xMidYMid slice" aria-hidden style={{ position: 'absolute', inset: 0 }}><circle cx="190" cy="70" r="54" fill={shape} /><rect x="24" y="28" width="70" height="38" rx="19" fill="var(--color-surface)" opacity=".7" /></svg>}
        <span className="lvl" data-level={s.level} style={{ position: 'absolute', left: 12, top: 12 }}>{s.level}</span>
      </span>
      <span className="scen-body">
        <span className="scen-title">{shown.title}</span>
        <span className="scen-desc">{shown.description}</span>
        <span className="scen-foot">
          <span className="card-meta"><i className="ph ph-clock" />{t('common.min', { n: s.minutes })} · {t('scen.targetCount', { n: s.targets.length })}</span>
          <span className="scen-go" aria-hidden>{t('scen.go')}<i className="ph-fill ph-play" /></span>
        </span>
      </span>
    </button>
  )
}

type Common = { backend: Backend }

const TINTS = ['var(--color-accent-tint)', 'var(--color-ok-tint)', 'var(--color-warn-tint)']

export function Home({ backend, onStart, goScen, goPath, go, onAddOwn, goPage }: Common & { onStart: (s: Scenario) => void; goScen: () => void; goPath: () => void; go: (to: PathGo) => void; onAddOwn: (word: string) => void; goPage: (to: 'news' | 'arena') => void }) {
  const { t, locale, scenario } = useI18n()
  const { data, error, reload } = useLoad(() => backend.dashboard())
  const prog = useLoad(() => backend.progress()) // minutes this week: the page works without it
  const nowMs = useNow()
  if (!data) return <Pending error={error} reload={reload} />
  const { user, next, recommended, streak, words_learned, daily } = data
  const now = new Date(nowMs)
  const greet = t(greetKey(now.getHours()))
  const nextShown = next && scenario(next)
  const done = daily.filter((d) => d.done).length
  const minutes = prog.data ? prog.data.week.reduce((n, d) => n + d.minutes, 0) : null
  return (
    <div className="home" style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <header data-home-greeting className="page-head">
        <div className="kicker">{now.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        <h1>{greet}, {user.name || t('greet.there')}.</h1>
      </header>

      <section className="hero" aria-label={t('home.next')} data-home-next>
        <div className="hero-main">
          {next && nextShown ? (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span className="hero-face"><EmmaFace mode="idle" size={40} /></span>
                <div>
                  <div className="kicker">{t('home.todaySession', { n: next.minutes })}</div>
                  <div className="card-meta" style={{ fontSize: 14 }}>{t('home.withEmma')}</div>
                </div>
              </div>
              <h2 className="hero-title">{nextShown.title}</h2>
              <p style={{ margin: 0, color: 'var(--color-text-2)', maxWidth: 520 }}>{nextShown.description} {next.targets.length > 0 && t('home.useWords')}</p>
              {next.targets.length > 0 && <div className="chips">{next.targets.map((w) => <span key={w} className="chip">{w}</span>)}</div>}
              <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', marginTop: 6 }}>
                <button className="btn btn-primary btn-lg btn-mic" data-home-start onClick={() => onStart(next)}><span className="btn-mic-i"><i className="ph ph-microphone" /></span>{t('home.start')}</button>
                <button type="button" className="link" onClick={goScen}>{t('home.otherScen')}</button>
              </div>
            </>
          ) : (
            <div className="empty">
              <i className="ph ph-chats-circle" />
              <div>{t('home.noScenarios')}</div>
              <button className="btn btn-primary" onClick={goScen}>{t('home.all')}</button>
            </div>
          )}
        </div>
        <div className="hero-side" data-home-daily>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <Ring value={done} max={daily.length || 1} size={72} label={t('home.tasksLeft', { n: done, t: daily.length })}><b style={{ fontSize: 16 }}>{done}/{daily.length}</b></Ring>
            <div><div style={{ fontWeight: 700 }}>{t('home.dailyGoal')}</div><div className="card-meta" style={{ fontSize: 14 }}>{done === daily.length ? t('home.allDone') : t('home.tasksLeft', { n: done, t: daily.length })}</div></div>
          </div>
          <ul className="checklist">
            {daily.map((d) => (
              <li key={d.key} data-done={d.done}>
                <span className="check" aria-hidden>{d.done && <i className="ph ph-check" />}</span>
                <span style={{ flex: 1 }}>{t(`daily.${d.key}.t` as Key, { n: d.target })}<span className="card-meta">{t(`daily.${d.key}.s` as Key, { v: d.value, t: d.target })}</span></span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <div className="home-row">
        <div style={{ flex: '3 1 420px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <PathToday backend={backend} onStart={onStart} go={go} goPath={goPath} />
          <div className="card elev-sm" data-home-search style={{ padding: 20, gap: 10 }}>
            <div className="card-kicker">{t('home.lookup')}</div>
            <DictionaryTab backend={backend} onAdded={() => undefined} onAddOwn={onAddOwn} />
          </div>
        </div>
        <section className="stat-grid" aria-label={t('home.thisWeek')} style={{ flex: '2 1 260px' }}>
          <div className="stat stat-accent"><b>{streak}</b><span>{t('home.streak')}</span></div>
          <div className="stat stat-ok"><b>{words_learned}</b><span>{t('home.learned')}</span></div>
          {minutes !== null && <div className="stat"><b>{minutes}</b><span>{t('home.minWeek')}</span></div>}
          <div className="stat">
            <b>{user.level}</b>
            <span>{user.next_level ? t('home.levelTo', { pct: user.level_progress, level: user.next_level }) : t('home.topLevel')}</span>
            {user.next_level && <span className="bar"><span style={{ width: `${user.level_progress}%` }} /></span>}
          </div>
        </section>
      </div>

      <div className="only-mobile explore" role="group" aria-label={t('home.explore')}>
        <button type="button" className="tile" onClick={() => goPage('news')}><i className="ph ph-newspaper" />{t('nav.news')}</button>
        {user.settings.arena_on && <button type="button" className="tile" onClick={() => goPage('arena')}><i className="ph ph-trophy" />{t('nav.arena')}</button>}
      </div>

      <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="section-head">
          <h2>{t('home.recommended', { level: user.level })}</h2>
          <button className="link" onClick={goScen}>{t('home.all')}</button>
        </div>
        <div className="scen-grid">
          {recommended.map((s, i) => {
            const shown = scenario(s)
            const art = scenarioArt(s.id)
            return (
              <button key={s.id} className="scen-card" data-scenario={s.id} onClick={() => onStart(s)}>
                <span className={art ? 'scen-band has-art' : 'scen-band'} style={{ background: TINTS[i % TINTS.length], ...art }}><span className="lvl" data-level={s.level}>{s.level}</span></span>
                <span className="scen-body"><span className="scen-title">{shown.title}</span><span className="card-meta">{t('common.min', { n: s.minutes })} · {t('scen.targetCount', { n: s.targets.length })}</span></span>
              </button>
            )
          })}
        </div>
      </section>
    </div>
  )
}

export function Scenarios({ backend, onStart }: Common & { onStart: (s: Scenario) => void }) {
  const { t, scenario } = useI18n()
  const [filter, setFilter] = useState<'All' | Level>('All')
  const [q, setQ] = useState('')
  const { data, error, reload } = useLoad(() => backend.scenarios())
  const dash = useLoad(() => backend.dashboard()) // the next one on the learner's path, for the banner
  const list = useMemo(() => {
    const words = q.trim().toLowerCase()
    return (data ?? []).filter((s) => (filter === 'All' || s.level === filter) && (!words || `${scenario(s).title} ${scenario(s).description} ${s.title}`.toLowerCase().includes(words)))
  }, [data, filter, q, scenario])
  const next = dash.data?.next
  return (
    <div style={{ ...stack, gap: 20 }}>
      <header className="page-head">
        <div className="kicker">{t('nav.speak')}</div>
        <h1>{t('scen.title2')}</h1>
        <p>{t('scen.sub')}</p>
      </header>
      {next && (
        <section className="banner-dark" aria-label={t('home.next')} data-scen-next>
          <span className="banner-face"><EmmaFace mode="idle" size={44} /></span>
          <div style={{ flex: '1 1 280px', minWidth: 0 }}>
            <div style={{ fontSize: 13, opacity: 0.85 }}>{t('scen.nextOnPath', { level: next.level, n: next.minutes })}</div>
            <div className="banner-title">{scenario(next).title}</div>
            <div style={{ fontSize: 14, opacity: 0.85 }}>{next.targets.join(' · ')}</div>
          </div>
          <button type="button" className="btn btn-lg banner-btn" onClick={() => onStart(next)}><i className="ph ph-microphone" />{t('home.start')}</button>
        </section>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
        <label className="search">
          <i className="ph ph-magnifying-glass" aria-hidden />
          <span className="sr-only">{t('scen.search')}</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('scen.search')} data-scen-search />
        </label>
        <div role="group" aria-label={t('scen.level')} className="pills">
          {(['All', ...LEVELS] as const).map((f) => (
            <button key={f} type="button" onClick={() => setFilter(f)} className="pill" aria-pressed={filter === f}>{f === 'All' ? t('scen.all') : f}</button>
          ))}
        </div>
      </div>
      {!data ? (
        <Pending error={error} reload={reload} />
      ) : list.length === 0 ? (
        <div className="card empty empty-center">
          <i className="ph ph-magnifying-glass" />
          <div>{q ? t('scen.noMatch', { q }) : t('scen.none', { level: filter })}</div>
          <button type="button" className="btn btn-secondary" onClick={() => (setQ(''), setFilter('All'))}>{t('scen.showAll')}</button>
        </div>
      ) : (
        <div className="scen-grid" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(240px,1fr))' }}>
          {list.map((s) => <ScenarioCard key={s.id} s={s} onStart={onStart} />)}
        </div>
      )}
    </div>
  )
}

/** A score's colour: good from 80, close from 60, below that it needs work. */
const scoreTone = (n: number) => (n >= 80 ? 'ok' : n >= 60 ? 'warn' : 'bad')
const TONE_COLOR = { ok: 'var(--color-ok)', warn: 'var(--color-warn)', bad: 'var(--color-bad)' }

export function Summary({ backend, result, goScen, goHome, goVocab }: Common & { result: SessionResult; goScen: () => void; goHome: () => void; goVocab: () => void }) {
  const { t, scenario: localize } = useI18n()
  const badgeText = useBadgeText()
  const { scenario, analysis, seconds } = result
  const newBadges = result.new_badges ?? []
  const [busy, setBusy] = useState(false)
  const mm = Math.floor(seconds / 60)
  const ss = String(Math.round(seconds % 60)).padStart(2, '0')
  const used = analysis.used_targets.map((w) => w.toLowerCase())
  const usedN = scenario.targets.filter((w) => used.includes(w.toLowerCase())).length
  async function addToReview() {
    setBusy(true)
    try {
      await backend.addWords([...scenario.targets, ...analysis.new_words.map((w) => w.word)])
    } finally {
      setBusy(false)
      goVocab()
    }
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <section className="hero" aria-label={t('sum.score')} style={{ alignItems: 'center', gap: 28 }}>
        <Ring value={analysis.score} size={140} stroke={12} color={TONE_COLOR[scoreTone(analysis.score)]} label={`${t('sum.score')} ${analysis.score}`}>
          <span style={{ fontFamily: 'var(--font-heading)', fontSize: 42, display: 'block' }}>{analysis.score}</span>
          <span className="card-meta" style={{ justifyContent: 'center' }}>{t('sum.score')}</span>
        </Ring>
        <div style={{ flex: '1 1 320px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="kicker">{t('sum.kicker', { title: localize(scenario).title })}</div>
          <h1 style={{ margin: 0, fontSize: 36, lineHeight: 1.1 }}>{analysis.title}</h1>
          {analysis.notes && <p style={{ margin: 0, color: 'var(--color-text-2)' }}>{analysis.notes}</p>}
          {result.level_change && <span className="chip ok" style={{ alignSelf: 'flex-start' }}><i className="ph ph-arrow-up" />{t('sum.levelUp', { from: result.level_change.from, to: result.level_change.to })}</span>}
        </div>
      </section>
      {newBadges.length > 0 && (
        <div className="feedback ok" role="status" data-new-badges style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <i className="ph-fill ph-trophy" style={{ fontSize: 22, color: 'var(--color-ok)' }} />
          <span><b>{t(newBadges.length === 1 ? 'ach.newBadge' : 'ach.newBadges', { names: newBadges.map((id) => badgeText(id, 'name')).join(', ') })}</b></span>
        </div>
      )}
      <section className="stat-row" aria-label={t('sum.numbers')}>
        <div className="stat"><b>{mm}:{ss}</b><span>{t('sum.time')}</span></div>
        <div className="stat stat-ok"><b>{usedN} / {scenario.targets.length}</b><span>{t('sum.targetUsed')}</span></div>
        <div className="stat" style={{ background: 'var(--color-warn-tint)', color: 'var(--color-warn-ink)' }}><b>{analysis.corrections.length}</b><span style={{ color: 'inherit' }}>{t('sum.corrections')}</span></div>
      </section>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'flex-start' }}>
        <section className="card elev-sm" style={{ flex: '3 1 420px', minWidth: 0, padding: 24, gap: 14 }}>
          <h2 style={{ margin: 0, fontSize: 22 }}>{t('sum.fixTitle')}</h2>
          {analysis.corrections.length === 0 && <div className="empty"><i className="ph ph-sparkle" />{t('sum.noFix')}</div>}
          {analysis.corrections.map((f, i) => (
            <div key={i} className="fix-card">
              <s style={{ color: 'var(--color-muted)' }}>{f.wrong}</s>
              <b style={{ color: 'var(--color-ok-ink)' }}>{f.right}</b>
              {f.why && <span style={{ fontSize: 14, color: 'var(--color-text-2)' }}>{f.why}</span>}
            </div>
          ))}
          <p className="card-meta" style={{ margin: 0 }}>{analysis.source === 'llm' ? t('sum.llm') : t('sum.basic')}</p>
        </section>
        <section className="card elev-sm" style={{ flex: '2 1 300px', minWidth: 0, padding: 20, gap: 4 }}>
          <h3 style={{ margin: '0 0 6px', font: '700 17px var(--font-body)' }}>{t('sum.targets')}</h3>
          {scenario.targets.map((w) => {
            const ok = used.includes(w.toLowerCase())
            return (
              <div key={w} className="kv-row">
                <b>{w}</b>
                <span style={{ color: ok ? 'var(--color-ok)' : 'var(--color-warn-ink)', fontWeight: 700, fontSize: 14 }}>{ok ? t('sum.used') : t('sum.notYet')}</span>
              </div>
            )
          })}
          {analysis.new_words.filter((w) => w.definition).map((w) => (
            <div key={w.word} className="kv-row">
              <b>{w.word}</b>
              <span className="card-meta" style={{ textAlign: 'right' }}>{w.definition}</span>
            </div>
          ))}
          <button className="btn btn-secondary" disabled={busy} onClick={addToReview} style={{ alignSelf: 'flex-start', marginTop: 10 }}><i className="ph ph-plus" />{t('sum.add')}</button>
        </section>
      </div>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <button className="btn btn-primary btn-lg" onClick={goScen}>{t('sum.next')}<i className="ph ph-arrow-right" /></button>
        <button type="button" className="link" onClick={goHome} style={{ marginLeft: 8 }}>{t('sum.back')}</button>
      </div>
    </div>
  )
}

export function Vocab({ backend, addWord, settings, onSetting, sub, onSub }: Common & { addWord?: { word: string; n: number } | null; settings: UserSettings; onSetting: (patch: Partial<UserSettings>) => void; sub: string | null; onSub: (s: string | null) => void }) {
  const { t } = useI18n()
  const { data, error, reload } = useLoad(() => backend.vocab())
  const [queue, setQueue] = useState<number[] | null>(null)
  const [updates, setUpdates] = useState<Record<number, VocabWord>>({})
  const [busy, setBusy] = useState(false)
  const view = viewOf(sub) // the part of the page is in the address (/vocabulary/words), so a reload or a link opens it
  const setView = (v: VocabView) => onSub(subOf(v))
  const prefs = prefsOf(settings as unknown as Record<string, unknown>)
  const [adding, setAdding] = useState(!!addWord) // opened from the search on the main page for a word that is not in the dictionary
  const [reviewN, setReviewN] = useState(0) // changes for each card shown, so a word asked again is asked afresh
  const pendingQueue = useRef<number[]>([]) // the words to do once the answer on the card has been read
  const [reviewMode, setReviewMode] = useState<Mode>(() => { try { const m = localStorage.getItem('talkwise.reviewMode'); return m === 'choice' || m === 'type' ? m : 'auto' } catch { return 'auto' } })
  const chooseMode = (m: Mode) => { setReviewMode(m); setReviewN((n) => n + 1); try { localStorage.setItem('talkwise.reviewMode', m) } catch { /* not remembered */ } }
  const [srsNote, setSrsNote] = useState<{ word: string; level: number; minutes: number } | null>(null) // what the last grade did: the new level and the wait
  const [finding, setFinding] = useState<{ id: number; word: string } | null>(null) // the word a picture is being searched for
  const refresh = useLatest(reload) // always the latest reload, for the listener below
  useEffect(() => {
    const again = () => refresh.current()
    window.addEventListener(VOCAB_CHANGED, again)
    return () => window.removeEventListener(VOCAB_CHANGED, again)
  }, [refresh])
  const [prefill] = useState(addWord ?? { word: '', n: 0 }) // a word typed in the dictionary that is not in it: starts the add form
  const wait = useWait()
  if (!data) return <Pending error={error} reload={reload} />

  const words = data.words.map((w) => updates[w.id] ?? w)
  // after a quiz some words are due again later, so without a manual queue the due list is recomputed from the latest data
  const dueNow = words.filter((w) => w.status === 'due_now')
  const waitingNew = words.filter((w) => w.status === 'new') // added, but not through the learning step yet: not reviewed until then
  const q = queue ?? sessionQueue(dueNow, prefs)
  const more = dueNow.filter((w) => !q.includes(w.id)).length // due words left over once this session's share is done
  const card = words.find((w) => w.id === q[0])

  /** The learner answered: the answer is the grade. The word is scheduled at once; the card stays for them to read the answer until Next. */
  async function answer(g: Grade) {
    if (!card) return
    setQueue(q) // keep this word on the card, with its answer, until Next (once it is graded it is no longer "due now")
    pendingQueue.current = g === 'again' ? [...q.slice(1), card.id] : q.slice(1)
    setBusy(true)
    try {
      const upd = await backend.reviewWord(card.id, g)
      setUpdates((u) => ({ ...u, [card.id]: upd }))
      setSrsNote({ word: card.word, ...outcome(card.srs_level ?? 0, card.lapses ?? 0, g) })
    } finally {
      setBusy(false)
    }
  }
  function next() {
    if (!card) return
    setQueue(pendingQueue.current)
    setReviewN((n) => n + 1)
  }
  async function removeWord(w: VocabWord) {
    if (!window.confirm(t(w.custom ? 'vocab.removeConfirm' : 'vocab.removeSharedConfirm', { word: w.word }))) return
    try {
      await backend.deleteWord(w.id)
    } catch {
      /* the reload below shows what is really there */
    }
    setQueue(null)
    reload()
  }
  /** Remove the ticked words together, after asking once (false: the learner said no, so the ticks stay). */
  async function removeWords(ws: VocabWord[]): Promise<boolean> {
    if (!window.confirm(t('list.deleteConfirm', { n: ws.length }))) return false
    try {
      await backend.deleteWords(ws.map((w) => w.id))
    } catch {
      /* the reload below shows what is really there */
    }
    setQueue(null)
    reload()
    return true
  }
  // a new picture is shrunk, uploaded, then attached; no file removes the picture
  async function changePicture(w: VocabWord, file: File | null) {
    const upd = await backend.setWordImage(w.id, file ? await backend.uploadImage(await resizeImage(file)) : null)
    setUpdates((u) => ({ ...u, [w.id]: upd }))
  }

  return (
    <div style={stack}>
      {view !== 'learn' && view !== 'cards' && (
        <header className="page-head" style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div className="kicker">{t('vocab.kicker', { n: dueNow.length })}</div>
            <h1>{t('vocab.title')}</h1>
          </div>
          {!adding && <button className="btn btn-secondary" data-open-add onClick={() => setAdding(true)}><i className="ph ph-plus" />{t('vocab.add')}</button>}
        </header>
      )}
      {view !== 'home' && view !== 'learn' && view !== 'cards' && <button className="btn btn-ghost" data-vocab-back onClick={() => (setView('home'), setQueue(null), setSrsNote(null))} style={{ alignSelf: 'flex-start', paddingLeft: 8 }}><i className="ph ph-arrow-left" />{t('vh.back')}</button>}
      {adding && <WordsPanel key={prefill.n} backend={backend} imagesEnabled={!!data.images_enabled} pictureSearch={!!data.picture_search} initialWord={prefill.word} onClose={() => setAdding(false)} onAdded={() => (setQueue(null), reload())} />}
      {view === 'quiz' && (
        <Quiz backend={backend} words={words.filter((w) => w.status !== 'new')} onReviewed={(w) => setUpdates((u) => ({ ...u, [w.id]: w }))} onExit={() => (setView('home'), setQueue(null))} />
      )}
      {view === 'plan' && <SrsPlan backend={backend} onReview={() => (setView('cards'), setQueue(null), reload())} />}
      {view === 'sets' && <WordPacks backend={backend} packId={packOf(sub)} onPack={(id) => onSub(subForPack(id))} onAdded={() => (setQueue(null), reload())} />}
      {view === 'list' && <WordList words={words} imagesEnabled={!!data.images_enabled} pictureSearch={!!data.picture_search} onFind={(w) => setFinding(w)} onRemove={removeWord} onRemoveMany={removeWords} onPicture={changePicture} />}
      {view === 'learn' && <Learn backend={backend} prefs={prefs} onExit={() => (setView('home'), setQueue(null), reload())} />}
      {view === 'home' && <VocabHome backend={backend} words={words} due={dueNow.length} session={sessionQueue(dueNow, prefs).length} waiting={waitingNew.length} onPack={(id) => onSub(subForPack(id))} onReview={() => (setQueue(sessionQueue(dueNow, prefs)), setSrsNote(null), setReviewN((n) => n + 1), setView('cards'))} onOpen={setView} />}
      {view === 'settings' && <ReviewSettings prefs={prefs} onSetting={onSetting} />}
      {view === 'cards' && (
        <div className="study" data-review-session>
          <ReviewTop left={card ? q.length : 0} label={t('vocab.title')} exitLabel={t('vh.back')} onExit={() => (setView('home'), setQueue(null), setSrsNote(null))} exitAttrs={{ 'data-vocab-back': true }} />
          <div className="study-modes"><Segmented label={t('rev.mode')} value={reviewMode} onChange={chooseMode} options={[{ value: 'auto', label: t('rev.auto') }, { value: 'choice', label: t('rev.choice') }, { value: 'type', label: t('rev.type') }]} /></div>
          {srsNote && card && <div data-srs-note role="status" style={{ alignSelf: 'center', textAlign: 'center', fontSize: 13, fontWeight: 600, color: 'var(--color-accent-ink)', background: 'var(--color-accent-tint)', padding: '6px 14px', borderRadius: 999 }}>{t('srs.note', { word: srsNote.word, level: srsNote.level, when: wait(srsNote.minutes) })}</div>}
          {!card ? (
            <div className="study-card centre">
              <i className="ph-fill ph-check-circle" style={{ fontSize: 56, color: 'var(--color-ok)' }} />
              <h2 style={{ margin: 0, fontSize: 30 }}>{t('vocab.caughtUp')}</h2>
              <div style={{ color: 'var(--color-text-2)' }}>{t('vocab.caughtUpSub')}</div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
                {more > 0 && <button className="btn btn-primary btn-lg" data-review-more onClick={() => (setQueue(sessionQueue(dueNow, prefs)), setReviewN((n) => n + 1))}>{t('vh.more', { n: more })}</button>}
                <button className="btn btn-secondary btn-lg" onClick={() => (setView('home'), setQueue(null), setSrsNote(null))}>{t('vh.back')}</button>
              </div>
            </div>
          ) : (
            <ReviewCard key={reviewN} card={card} pool={words} mode={reviewMode} busy={busy} prefs={prefs} onAnswer={answer} onNext={next} head={
              <>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center' }}>
                  <span className="tag tag-accent" title={levelTitle(card, t('level.estimated'), t('level.estimatedAi'))}>{levelText(card)}</span>
                  <span data-card-srs={card.srs_level ?? 0} title={t(`srs.d${Math.max(1, card.srs_level ?? 0)}` as Key)} className="mem-steps">
                    {[1, 2, 3, 4, 5, 6].map((n) => <i key={n} data-on={n <= (card.srs_level ?? 0)} />)}
                    <span style={{ marginLeft: 6 }}>{t(`srs.l${card.srs_level ?? 0}` as Key)}</span>
                  </span>
                </div>
                {prefs.showImage && card.image && <img data-card-image src={card.image} alt="" referrerPolicy="no-referrer" style={{ maxWidth: '100%', maxHeight: 180, objectFit: 'contain', background: '#fff', padding: 8, borderRadius: 20 }} />}
                {prefs.showImage && card.image && card.image_credit && <div className="card-meta" data-card-credit style={{ overflowWrap: 'anywhere' }}>{t('pic.credit', { credit: card.image_credit })}</div>}
                {(!card.image || card.image_auto) && data.picture_search && <button className="btn btn-ghost btn-sm" data-find-picture onClick={() => setFinding(card)}><i className="ph ph-magnifying-glass" />{t(card.image ? 'pic.another' : 'pic.find')}</button>}
              </>
            } />
          )}
        </div>
      )}
      <ImageCredits images={words.map((w) => w.image)} />
      {finding && <PictureSearch backend={backend} word={finding} onClose={() => setFinding(null)} onChosen={(upd) => (setUpdates((u) => ({ ...u, [upd.id]: upd })), setFinding(null), reload())} />}
    </div>
  )
}

export function Progress({ backend }: Common) {
  const { t, locale } = useI18n()
  const { data, error, reload } = useLoad(() => backend.progress())
  const ach = useLoad(() => backend.achievements()) // a nice-to-have: the page works without it
  const [review, setReview] = useState<{ id: string; title: string } | null>(null) // a recent conversation opened to read again
  if (!data) return <Pending error={error} reload={reload} />
  const top = Math.max(1, ...data.week.map((d) => d.minutes))
  const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'short' })
  const weekday = (iso: string) => new Date(iso + 'T12:00:00').toLocaleDateString(locale, { weekday: 'short' })
  const cur = data.levels.findIndex((l) => l.state === 'current')
  const now = cur >= 0 ? data.levels[cur] : null
  const nextLevel = cur >= 0 ? data.levels[cur + 1] : null
  const minutes = data.week.reduce((n, d) => n + d.minutes, 0)
  return (
    <div style={stack}>
      <header className="page-head">
        <div className="kicker">{t('prog.kicker')}</div>
        <h1>{now && nextLevel ? t('prog.wayTo', { pct: now.percent, level: nextLevel.level }) : t('prog.title')}</h1>
      </header>
      <section className="hero" style={{ flexDirection: 'column', gap: 16 }} aria-label={t('prog.cefr')}>
        <div className="section-head"><h3>{t('prog.cefr')}</h3></div>
        <ol className="stepper">
          {data.levels.map((l) => (
            <li key={l.level} data-state={l.state}>
              <span className="stage-dot" data-state={l.state}>{l.state === 'done' ? <i className="ph ph-check" /> : l.level}</span>
              <span className="stepper-t">{l.level}</span>
              <span className="card-meta" style={{ fontSize: 12 }}>{l.words_from === 0 ? t('prog.wordsStart') : t('prog.wordsFrom', { n: l.words_from.toLocaleString(locale) })}</span>
            </li>
          ))}
        </ol>
        {now && <span className="bar" style={{ height: 10 }}><span style={{ width: `${now.percent}%` }} /></span>}
      </section>
      {ach.data && <StreakCard a={ach.data} />}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'stretch' }}>
        <section className="card elev-sm" style={{ flex: '2 1 320px', padding: 24, gap: 14 }}>
          <div className="section-head"><h3>{t('prog.minutes')}</h3><span className="card-meta">{t('home.minWeek')}: <b style={{ color: 'var(--color-text)' }}>{minutes}</b></span></div>
          <div className="week-chart">
            {data.week.map((d, i) => (
              <div key={d.date} title={t('common.min', { n: d.minutes })}>
                <span className="card-meta" style={{ fontWeight: 700, color: 'var(--color-text)' }}>{d.minutes || ''}</span>
                <span className="week-bar" data-today={i === data.week.length - 1} style={{ height: `${Math.max((d.minutes / top) * 100, 4)}%` }} />
                <span className="card-meta">{weekday(d.date)}</span>
              </div>
            ))}
          </div>
        </section>
        <section className="card elev-sm" style={{ flex: '3 1 380px', padding: '16px 20px', gap: 8 }}>
          <h3 style={{ margin: '4px 0', font: '700 17px var(--font-body)' }}>{t('prog.recent')}</h3>
          {data.history.length === 0 ? (
            <div className="empty"><i className="ph ph-chats-circle" />{t('prog.none')}</div>
          ) : (
            <table className="table">
              <thead><tr><th>{t('prog.conversation')}</th><th>{t('prog.date')}</th><th style={{ textAlign: 'right' }}>{t('prog.score')}</th></tr></thead>
              <tbody>
                {data.history.map((h) => (
                  <tr key={h.id} data-history-row={h.id} tabIndex={0} role="button" aria-label={`${t('prog.openSession')}: ${h.title}`} onClick={() => setReview(h)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setReview(h))} style={{ cursor: 'pointer' }}><td style={{ fontWeight: 600 }}><i className="ph ph-chats-circle" style={{ marginRight: 6, color: 'var(--color-accent)' }} />{h.title}</td><td className="card-meta" style={{ display: 'table-cell' }}>{fmtDate(h.ended_at)}</td><td style={{ textAlign: 'right' }}>{h.score === null || h.score === undefined ? '–' : <span className={`tag tag-${h.score >= 80 ? 'ok' : h.score >= 60 ? 'warn' : 'bad'}`}>{h.score}</span>}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
      {ach.data && <BadgeGrid a={ach.data} />}
      {review && <SessionReviewModal backend={backend} id={review.id} title={review.title} onClose={() => setReview(null)} />}
    </div>
  )
}

type SettingsProps = { backend: Backend; user: User; session: MockSession; demo: boolean; setDemo: (v: boolean) => void; offline: boolean; onSetting: (patch: Partial<UserSettings>) => void; onOpenProfile: () => void; onSignedIn: (r: SignIn) => void; replay: () => void; replayTour: () => void; onLogout: () => void; goBilling: () => void }

const GOAL_PRESETS = [5, 10, 15, 20, 30]

export function Settings({ backend, user, session, demo, setDemo, offline, onSetting, onOpenProfile, onSignedIn, replay, replayTour, onLogout, goBilling }: SettingsProps) {
  const { t } = useI18n()
  const buddy = useBuddyWalk(user.settings, onSetting)
  const lookupFab = useLookupFab()
  const [auth, setAuth] = useState<AuthConfig | null>(null) // what kinds of account the API offers
  const googleId = auth?.google_client_id ?? null
  useEffect(() => {
    authConfig().then(setAuth)
  }, [])
  const { pref, setPref } = useTheme()
  const s = user.settings
  const voices = useEnglishVoices()
  const [slot, setSlot] = useState<VoiceSlot>(getVoicePref() ?? DEFAULT_SLOT)
  const hostedVoices = useHostedSlots()
  const slots = { ...availableSlots(voices), ...Object.fromEntries(Object.entries(hostedVoices).filter(([, on]) => on)) } // the server's voices count too
  const pace = (PACES as string[]).includes(s.pace) ? (s.pace as Pace) : 'Normal'
  // A saved goal that is not one of the presets (set elsewhere) stays selectable.
  const goals = [...new Set([...GOAL_PRESETS, s.daily_goal_min])].sort((a, b) => a - b)

  const choosePace = (p: Pace) => {
    setPace(p) // apply before the preview so the sample is read at the new pace
    onSetting({ pace: p })
    speak(sample())
  }
  const chooseVoice = (s: VoiceSlot) => {
    setSlot(s)
    setVoicePref(s)
    speak(sample())
  }
  const toggle = (on: boolean, flip: () => void, label: string) => (
    <button className="togglerow" onClick={flip} aria-label={label} aria-pressed={on}>
      <span className="switch" data-on={on}><span /></span>
    </button>
  )
  const row = (title: string, sub: string, right: React.ReactNode) => (
    <div key={title} className="set-row">
      <div className="set-row-text"><b>{title}</b>{sub && <span>{sub}</span>}</div>
      {right}
    </div>
  )
  const account = user.account?.provider === 'google' ? t('set.googleAs', { email: user.account.email ?? '' }) : user.account ? t('set.signedInAs', { email: user.account.email ?? '' }) : session.guest ? t('set.guest') : t('set.signedInAs', { email: session.email })
  return (
    <div style={{ ...stack, maxWidth: 1000 }}>
      <header className="page-head"><div className="kicker">{t('set.kicker')}</div><h1>{t('set.title')}</h1></header>

      <section className="hero" aria-label={t('set.account')} style={{ alignItems: 'center', gap: 18 }}>
        <button type="button" className="me-open" data-edit-profile onClick={onOpenProfile} style={{ flex: '1 1 260px', gap: 16 }} aria-label={t('prof.title')}>
          <Avatar user={user} size={72} frame={user.settings.frame} />
          <span style={{ display: 'flex', flexDirection: 'column', textAlign: 'left' }}>
            <b style={{ fontSize: 20 }}>{user.name || t('common.learner')}</b>
            <span className="card-meta" style={{ fontSize: 14 }}>{account} · {t('common.levelLabel', { level: user.level })}</span>
            <span className="link" style={{ fontSize: 14, marginTop: 2 }}>{t('prof.title')}</span>
          </span>
        </button>
        {!user.account && !offline && auth?.password_login ? (
          <div data-settings-signup className="signup-box">
            <div><b>{t('set.signupTitle')}</b> <span>{t('set.signupSub')}</span></div>
            {googleId && (
              <div data-settings-google>
                <GoogleButton clientId={googleId} claimGuest onSignedIn={onSignedIn} />
                <div className="divider" style={{ marginTop: 12 }}><span>{t('login.orEmail')}</span></div>
              </div>
            )}
            <EmailForm mode="signup" claimGuest onDone={onSignedIn} />
          </div>
        ) : (
          !user.account && googleId && !offline && <div data-settings-google className="signup-box"><div><b>{t('set.googleTitle')}</b> <span>{t('set.googleSub')}</span></div><GoogleButton clientId={googleId} claimGuest onSignedIn={onSignedIn} /></div>
        )}
      </section>

      <div className="settings-grid">
        <section className="set-group" aria-label={t('set.learning')}>
          <h2>{t('set.learning')}</h2>
          {row(t('set.daily'), t('set.dailySub'), <Segmented label={t('set.daily')} value={s.daily_goal_min} onChange={(n) => onSetting({ daily_goal_min: n })} options={goals.map((n) => ({ value: n, label: String(n) }))} />)}
          {row(t('set.liveCorr'), t('set.liveCorrSub'), toggle(s.fix_on, () => onSetting({ fix_on: !s.fix_on }), t('set.liveCorr')))}
          {row(t('set.level'), t('common.levelLabel', { level: user.level }), <button type="button" className="link" onClick={replay}>{t('set.retake')}</button>)}
        </section>

        <section className="set-group" aria-label={t('set.teacher')}>
          <h2>{t('set.voiceGroup')}</h2>
          {row(t('set.teacher'), t('set.teacherSub'), <span className="tag tag-neutral">{t('set.teacherVal')}</span>)}
          {row(t('set.pace'), t('set.paceSub'), <Segmented label={t('set.pace')} value={pace} onChange={choosePace} options={PACES.map((p) => ({ value: p, label: t(`pace.${p}` as Key) }))} />)}
          {row(
            t('set.voice'),
            supported() && voices.length ? t('set.voiceSub') : t('set.voiceNone'),
            supported() && voices.length > 0 && (
              <div data-voice-slots style={{ display: 'grid', gridTemplateColumns: 'repeat(2, auto)', gap: 6, maxWidth: '100%' }}>
                {VOICE_SLOTS.map((s) => (
                  <button key={slotKey(s)} type="button" className="look-pick" data-voice-slot={slotKey(s)} aria-pressed={slotKey(s) === slotKey(slot)} disabled={!slots[slotKey(s)]} title={slots[slotKey(s)] ? undefined : t('set.voiceMissing')} onClick={() => chooseVoice(s)} style={{ flexDirection: 'row', gap: 8, padding: '8px 12px', opacity: slots[slotKey(s)] ? 1 : 0.45 }}>
                    <i className={`ph ${s.gender === 'female' ? 'ph-gender-female' : 'ph-gender-male'}`} />
                    <span>{t(`voice.${s.gender}` as Key)} · {s.accent.toUpperCase()}</span>
                  </button>
                ))}
              </div>
            ),
          )}
        </section>

        <section className="set-group" aria-label={t('set.app')}>
          <h2>{t('set.app')}</h2>
          {row(t('set.language'), t('set.languageSub'), <LangSwitch />)}
          {row(t('set.theme'), t('set.themeSub'), <Segmented label={t('set.theme')} value={pref} onChange={setPref} options={THEME_PREFS.map((p) => ({ value: p, label: t(`theme.${p}` as Key) }))} />)}
          {row(t('look.walk'), isMascot(s.mascot) ? t(buddy.narrow ? 'look.walkPhone' : 'look.walkSub') : t('set.buddyPick'), <span data-settings-buddy style={isMascot(s.mascot) ? undefined : { opacity: 0.45, pointerEvents: 'none' }}>{toggle(isMascot(s.mascot) && buddy.on, () => buddy.set(!buddy.on), t('look.walk'))}</span>)}
          {row(t('look.nudge'), isMascot(s.mascot) ? t('look.nudgeSub') : t('set.buddyPick'), <span data-settings-nudge style={isMascot(s.mascot) ? undefined : { opacity: 0.45, pointerEvents: 'none' }}>{toggle(isMascot(s.mascot) && s.nudge_on !== false, () => onSetting({ nudge_on: s.nudge_on === false }), t('look.nudge'))}</span>)}
          {row(t('look.nudgeTry'), t('look.nudgeTrySub'), <button type="button" className="btn btn-secondary btn-sm" data-settings-nudge-try disabled={!(isMascot(s.mascot) && s.nudge_on !== false)} onClick={() => window.dispatchEvent(new Event(NUDGE_TEST))}>{t('look.nudgeTryBtn')}</button>)}
          {row(t('set.lookupFab'), t('set.lookupFabSub'), <span data-settings-lookup>{toggle(lookupFab, () => setLookupFab(!lookupFab), t('set.lookupFab'))}</span>)}
          {row(t('set.demo'), t('set.demoSub'), toggle(demo, () => setDemo(!demo), t('set.demo')))}
        </section>

        <section className="set-group" aria-label={t('set.arenaGroup')}>
          <h2>{t('set.arenaGroup')}</h2>
          {!offline && row(t('set.arena'), t('set.arenaSub'), <span data-settings-arena>{toggle(!!s.arena_on, () => onSetting({ arena_on: !s.arena_on }), t('set.arena'))}</span>)}
          {!offline && s.arena_on && row(t('set.board'), t('set.boardSub'), <span data-settings-board>{toggle(!s.board_hidden, () => onSetting({ board_hidden: !s.board_hidden }), t('set.board'))}</span>)}
          {row('Premium', user.admin ? t('bill.adminPremium') : user.premium ? t('set.premiumOn') : t('set.premiumOff'), user.admin ? null : <button type="button" className="link" onClick={goBilling}>{t('set.seePlans')}</button>)}
        </section>
      </div>
      {offline && <p className="card-meta" style={{ margin: 0 }}>{t('set.offline')}</p>}
      <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" className="link" data-replay-tour onClick={replayTour}><i className="ph ph-compass" /> {t('set.tour')}</button>
        <button type="button" className="link danger" onClick={onLogout}><i className="ph ph-sign-out" /> {t('common.logout')}</button>
      </div>
      {user.admin && <SourcesCredits />}
      <p className="card-meta" data-version-note style={{ display: 'flex', alignItems: 'center', margin: 0 }}>{t('set.version', { v: VERSION })}<LlmDot backend={backend} /></p>
    </div>
  )
}

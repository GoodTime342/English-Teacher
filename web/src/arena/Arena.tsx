import { useCallback, useEffect, useRef, useState } from 'react'
import { codeFrom, duelGroups, hoursLeft, inviteLink, tally } from './duelList'
import Avatar from '../profile/Avatar'
import type { Backend } from '../backend'
import { useLoad } from '../ui/hooks'
import { Pending } from '../ui/Pending'
import FeatureHeading from '../ui/FeatureHeading'
import { useI18n, type Key } from '../i18n'
import Req from '../ui/Req'
import Modal from '../ui/Modal'
import Segmented from '../ui/Segmented'
import { speak } from '../audio/speech'
import type { ArenaDuel, ArenaFriend, ArenaInfo, ArenaPerson, BoardBy, DuelAnswer, DuelQuestionShown, XpLevel } from '../types'
import { apiErrorCode } from '../vocab/wordForm'

const A = 'var(--color-accent)'
const OK = 'var(--color-success, #3f8f5a)'
const BAD = 'var(--color-danger)'
type Go = (page: 'arena' | 'board' | 'friends') => void

/** The reason for a failed arena call in the learner's words; the raw error when there is no text for it. */
function useProblem() {
  const { t } = useI18n()
  return (e: unknown) => {
    const code = apiErrorCode(e)
    const key = `arena.err.${code}` as Key
    return code && t(key) !== key ? t(key) : String((e as Error).message ?? e).includes('arena_offline') ? t('arena.offline') : t('arena.err.other')
  }
}

/** Where a duel's words came from, in words: "A2 words", or the word set's name. */
function useSourceName() {
  const { t } = useI18n()
  return (s: string) => (/^[ABC][12]$/.test(s) ? t('arena.levelWords', { level: s }) : s.replace(/-/g, ' ').replace(/^\w/, (c) => c.toUpperCase()))
}

function Who({ p, size = 32, sub }: { p: ArenaPerson; size?: number; sub?: string }) {
  const { t } = useI18n()
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
      <Avatar user={{ name: p.name, avatar: p.avatar }} size={size} frame={p.frame} />
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</div>
        <div className="card-meta">{[p.xp_level ? t('arena.lv', { n: p.xp_level }) : '', p.level, sub].filter(Boolean).join(' · ')}</div>
      </div>
    </div>
  )
}

/** The XP level with the bar to the next one. */
export function XpBar({ xp, compact = false }: { xp: XpLevel; compact?: boolean }) {
  const { t, locale } = useI18n()
  const pct = Math.round((xp.into / xp.need) * 100)
  return (
    <div data-xp-bar style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: compact ? 140 : 220 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, justifyContent: 'space-between' }}>
        <span style={{ fontWeight: 600, color: A }}><i className="ph ph-lightning" /> {t('arena.lv', { n: xp.level })}</span>
        <span className="card-meta">{t('arena.toNext', { n: (xp.need - xp.into).toLocaleString(locale), next: xp.level + 1 })}</span>
      </div>
      <div style={{ height: 8, borderRadius: 4, background: 'var(--color-neutral-800)', overflow: 'hidden' }} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div style={{ width: `${pct}%`, height: '100%', background: A, borderRadius: 4, transition: 'width .4s ease' }} />
      </div>
    </div>
  )
}

/** Pick a friend (unless one is given) and where the words come from, then start the duel: the challenger plays first. */
function ChallengeModal({ info, friend, backend, onClose, onStart }: { info: ArenaInfo; friend?: ArenaFriend; backend: Backend; onClose: () => void; onStart: (d: ArenaDuel) => void }) {
  const { t, lang } = useI18n()
  const problem = useProblem()
  const [who, setWho] = useState(friend?.id ?? info.friends[0]?.id ?? '')
  const [source, setSource] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const go = async () => {
    setBusy(true)
    setError('')
    try {
      onStart(await backend.challenge(who, source))
    } catch (e) {
      setError(problem(e))
      setBusy(false)
    }
  }
  return (
    <Modal title={t('arena.challengeTitle')} onClose={onClose} width={460}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-challenge>
        <div className="field">
          <label htmlFor="ch-who">{t('arena.opponent')}</label>
          <select id="ch-who" className="input" value={who} onChange={(e) => setWho(e.target.value)}>
            {info.friends.map((f) => <option key={f.id} value={f.id}>{f.name}{f.level ? ` · ${f.level}` : ''}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="ch-src">{t('arena.words')}</label>
          <select id="ch-src" className="input" value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">{t('arena.wordsAuto')}</option>
            <optgroup label={t('arena.byLevel')}>{info.sources.levels.map((l) => <option key={l} value={l}>{t('arena.levelWords', { level: l })}</option>)}</optgroup>
            <optgroup label={t('arena.bySet')}>{info.sources.sets.map((s) => <option key={s.id} value={s.id}>{lang === 'vi' ? s.title_vi : s.title}</option>)}</optgroup>
          </select>
        </div>
        <p className="card-meta" style={{ margin: 0 }}>{t('arena.rules')}</p>
        {error && <p role="alert" style={{ margin: 0, color: BAD, fontSize: 13 }}>{error}</p>}
        <div><button type="button" className="btn btn-primary" data-challenge-go disabled={!who || busy} onClick={go}><i className="ph ph-sword" />{t('arena.playFirst')}</button></div>
      </div>
    </Modal>
  )
}

function DuelRow({ d, onOpen, onDecline }: { d: ArenaDuel; onOpen: () => void; onDecline?: () => void }) {
  const { t } = useI18n()
  const sourceName = useSourceName()
  const toPlay = (d.status === 'waiting' && !d.mine && !d.played) || (d.status === 'draft' && d.mine)
  const state =
    d.status === 'done' ? t(`arena.res.${d.result}` as Key) : d.status === 'expired' ? t('arena.expired') : d.status === 'declined' ? t('arena.declined') : toPlay ? (d.status === 'draft' ? t('arena.unfinished') : t('arena.yourTurn', { h: hoursLeft(d.expires_at) })) : t('arena.theirTurn', { h: hoursLeft(d.expires_at) })
  const color = d.result === 'win' ? OK : d.result === 'loss' ? BAD : toPlay ? A : undefined
  return (
    <div data-duel={d.id} data-duel-status={d.status} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderTop: '1px solid var(--color-divider)', flexWrap: 'wrap' }}>
      <div style={{ flex: 1, minWidth: 160 }}><Who p={{ ...d.other, level: '' }} sub={sourceName(d.source)} /></div>
      <div style={{ textAlign: 'right' }}>
        <div style={{ fontWeight: 600, color }}>{state}</div>
        {d.my_score !== null && <div className="card-meta">{d.their_score !== null ? `${d.my_score} – ${d.their_score}` : t('arena.myScore', { n: d.my_score })}</div>}
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        {toPlay ? (
          <>
            <button type="button" className="btn btn-primary" data-duel-play onClick={onOpen} style={{ padding: '4px 14px' }}><i className="ph ph-play" />{t('arena.play')}</button>
            {onDecline && <button type="button" className="btn btn-ghost" data-duel-decline onClick={onDecline} style={{ padding: '4px 10px' }}>{t('arena.decline')}</button>}
          </>
        ) : (
          (d.played || d.status === 'done') && <button type="button" className="btn btn-ghost" data-duel-view onClick={onOpen} style={{ padding: '4px 10px' }}>{t('arena.see')}</button>
        )}
      </div>
    </div>
  )
}

/** The Duels tab: my XP level and record, a challenge button, and my duels; `sub` "duel/12" opens one. */
export default function ArenaPage({ backend, sub, onSub, go }: { backend: Backend; sub: string | null; onSub: (s: string | null) => void; go: Go }) {
  const { t, locale } = useI18n()
  const problem = useProblem()
  const info = useLoad(() => backend.arena())
  const [picking, setPicking] = useState(false)
  const open = sub && /^duel\/\d+$/.test(sub) ? Number(sub.slice(5)) : null

  if (open !== null) return <DuelRoom key={open} id={open} backend={backend} onBack={() => (onSub(null), info.reload())} />
  if (!info.data) return info.error.includes('arena_offline') ? <p className="card-meta">{t('arena.offline')}</p> : <Pending error={info.error && problem(new Error(info.error))} reload={info.reload} />
  const a = info.data
  const g = duelGroups(a.duels)
  const decline = (id: number) => backend.declineDuel(id).then(info.reload, () => info.reload())
  const list = (title: string, items: ArenaDuel[], attr: string, canDecline = false) =>
    items.length > 0 && (
      <div className="card elev-sm" style={{ padding: 18, gap: 2 }} {...{ [attr]: true }}>
        <div style={{ fontSize: 16, fontWeight: 500, marginBottom: 4 }}>{title} <span className="card-meta">({items.length})</span></div>
        {items.map((d) => <DuelRow key={d.id} d={d} onOpen={() => onSub(`duel/${d.id}`)} onDecline={canDecline && !d.mine ? () => decline(d.id) : undefined} />)}
      </div>
    )
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }} data-arena>
      <FeatureHeading icon="sword" tone="peach"><h1>{t('nav.duels')}</h1></FeatureHeading>
      <div className="card elev-sm arena-overview" style={{ padding: 20, gap: 16 }}>
        <div style={{ display: 'flex', gap: 24, alignItems: 'center', flexWrap: 'wrap' }}>
          <Who p={{ ...a.me, xp_level: undefined }} size={48} />
          <div style={{ flex: 1, minWidth: 200 }}><XpBar xp={a.me.xp} /></div>
          <div style={{ display: 'flex', gap: 20 }}>
            <div><div style={{ fontSize: 22, fontWeight: 500 }}>{a.me.week_xp.toLocaleString(locale)}</div><div className="card-meta">{t('arena.weekXp')}</div></div>
            <div data-record><div style={{ fontSize: 22, fontWeight: 500 }}>{a.me.record.wins}–{a.me.record.losses}{a.me.record.draws ? `–${a.me.record.draws}` : ''}</div><div className="card-meta">{t('arena.record')}</div></div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          {a.friends.length > 0 ? (
            <button type="button" className="btn btn-primary" data-challenge-open onClick={() => setPicking(true)}><i className="ph ph-sword" />{t('arena.challenge')}</button>
          ) : (
            <>
              <button type="button" className="btn btn-primary" data-arena-add-friends onClick={() => go('friends')}><i className="ph ph-user-plus" />{t('arena.addFriends')}</button>
              <span className="card-meta">{t('arena.noFriends')}</span>
            </>
          )}
          <button type="button" className="btn btn-ghost" onClick={() => go('board')}><i className="ph ph-ranking" />{t('nav.board')}</button>
        </div>
      </div>
      {list(t('arena.toPlay'), g.toPlay, 'data-duels-to-play', true)}
      {list(t('arena.waiting'), g.waiting, 'data-duels-waiting')}
      {list(t('arena.done'), g.done.slice(0, 20), 'data-duels-done')}
      {a.duels.length === 0 && a.friends.length > 0 && <p className="card-meta" style={{ margin: 0 }}>{t('arena.noDuels')}</p>}
      {picking && <ChallengeModal info={a} backend={backend} onClose={() => setPicking(false)} onStart={(d) => (setPicking(false), onSub(`duel/${d.id}`))} />}
    </div>
  )
}

type Phase = { kind: 'intro' } | { kind: 'question'; q: DuelQuestionShown; score: number; total: number; picked: number | null; right: number | null; got: number | null } | { kind: 'over'; duel: ArenaDuel }

/** One duel: the intro, the ten timed questions, then the result (or "waiting for your friend"). */
function DuelRoom({ id, backend, onBack }: { id: number; backend: Backend; onBack: () => void }) {
  const { t } = useI18n()
  const sourceName = useSourceName()
  const problem = useProblem()
  const duel = useLoad(() => backend.duel(id))
  const [phase, setPhase] = useState<Phase>({ kind: 'intro' })
  const [error, setError] = useState('')
  const [left, setLeft] = useState(0)
  const busy = useRef(false)
  const deadline = useRef(0)

  const next = useCallback(async () => {
    try {
      const step = await backend.duelNext(id)
      if (step.done) return setPhase({ kind: 'over', duel: step.duel })
      deadline.current = Date.now() + step.question.ms_left
      setLeft(step.question.ms_left)
      setPhase({ kind: 'question', q: step.question, score: step.score, total: step.total, picked: null, right: null, got: null })
      if (step.question.say) speak(step.question.say)
    } catch (e) {
      setError(problem(e))
    }
  }, [backend, id, problem])

  const pick = useCallback(async (choice: number | null) => {
    if (phase.kind !== 'question' || phase.picked !== null || busy.current) return
    busy.current = true
    setPhase({ ...phase, picked: choice ?? -1 })
    try {
      const r = await backend.duelAnswer(id, phase.q.index, choice)
      setPhase({ ...phase, picked: choice ?? -1, right: r.answer, got: r.points, score: r.score })
      await new Promise((ok) => setTimeout(ok, 900))
      if (r.done && r.duel) setPhase({ kind: 'over', duel: r.duel })
      else await next()
    } catch (e) {
      setError(problem(e))
    } finally {
      busy.current = false
    }
  }, [phase, backend, id, next, problem])

  // the clock: the bar empties, and at zero the question is sent as unanswered
  useEffect(() => {
    if (phase.kind !== 'question' || phase.picked !== null) return
    const tick = setInterval(() => {
      const ms = deadline.current - Date.now()
      setLeft(Math.max(0, ms))
      if (ms <= 0) {
        clearInterval(tick)
        pick(null)
      }
    }, 100)
    return () => clearInterval(tick)
  }, [phase, pick])

  if (!duel.data) return <Pending error={duel.error && problem(new Error(duel.error))} reload={duel.reload} />
  const d = phase.kind === 'over' ? phase.duel : duel.data
  const back = <button type="button" className="btn btn-ghost" data-duel-back onClick={onBack}><i className="ph ph-arrow-left" />{t('arena.back')}</button>
  const myTurn = (d.status === 'draft' && d.mine) || (d.status === 'waiting' && !d.mine && !d.played)

  if (phase.kind === 'question') {
    const q = phase.q
    const pct = (left / (q.seconds * 1000)) * 100
    return (
      <div data-duel-room={id} style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 620 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span className="card-meta" data-duel-q={q.index}>{t('arena.qOf', { n: q.index + 1, total: phase.total })}</span>
          <span style={{ fontWeight: 600, color: A }} data-duel-score>{t('arena.points', { n: phase.score })}</span>
        </div>
        <div style={{ height: 6, borderRadius: 3, background: 'var(--color-neutral-800)', overflow: 'hidden' }}>
          <div style={{ width: `${pct}%`, height: '100%', background: pct < 30 ? BAD : A, transition: 'width .1s linear' }} />
        </div>
        <div className="card elev-sm" style={{ padding: 24, gap: 10, alignItems: 'center', textAlign: 'center' }}>
          <div className="card-meta">{t(`arena.kind.${q.kind}` as Key)}</div>
          {q.kind === 'listen' ? (
            <button type="button" className="btn btn-secondary" data-duel-listen onClick={() => q.say && speak(q.say)} style={{ fontSize: 18 }}><i className="ph ph-speaker-high" />{t('arena.listenAgain')}</button>
          ) : (
            <div style={{ fontSize: q.kind === 'word' ? 18 : 30, fontWeight: 500, overflowWrap: 'anywhere' }} data-duel-prompt>{q.prompt}</div>
          )}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
          {q.options.map((o, i) => {
            const isRight = phase.right === i
            const isWrongPick = phase.right !== null && phase.picked === i && !isRight
            return (
              <button key={i} type="button" className="card option" data-duel-option={i} disabled={phase.picked !== null} onClick={() => pick(i)} style={{ textAlign: 'left', boxShadow: isRight ? `inset 0 0 0 2px ${OK}` : isWrongPick ? `inset 0 0 0 2px ${BAD}` : undefined, opacity: phase.right !== null && !isRight && !isWrongPick ? 0.55 : 1 }}>
                {o}
              </button>
            )
          })}
        </div>
        <div style={{ minHeight: 22, fontWeight: 600, color: phase.got ? OK : BAD }} role="status" data-duel-feedback>
          {phase.got !== null && (phase.got > 0 ? t('arena.gotPoints', { n: phase.got }) : phase.picked === -1 ? t('arena.timeUp') : t('arena.wrong'))}
        </div>
        {error && <p role="alert" style={{ color: BAD, margin: 0 }}>{error}</p>}
      </div>
    )
  }

  if (myTurn && phase.kind === 'intro') {
    return (
      <div data-duel-room={id} style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 560 }}>
        {back}
        <div className="card elev-sm" style={{ padding: 24, gap: 14 }}>
          <div style={{ fontSize: 22, fontWeight: 500 }}>{t('arena.vs', { name: d.other.name })}</div>
          <Who p={d.other} size={44} sub={sourceName(d.source)} />
          <ul style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <li>{t('arena.how1')}</li>
            <li>{t('arena.how2')}</li>
            <li>{d.mine ? t('arena.how3first') : t('arena.how3second')}</li>
          </ul>
          {error && <p role="alert" style={{ color: BAD, margin: 0 }}>{error}</p>}
          <div><button type="button" className="btn btn-primary" data-duel-start onClick={next}><i className="ph ph-play" />{t('arena.start')}</button></div>
        </div>
      </div>
    )
  }

  return (
    <div data-duel-room={id} style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 720 }}>
      {back}
      <DuelResult d={d} />
    </div>
  )
}

function Marks({ answers, n }: { answers?: DuelAnswer[]; n: number }) {
  const a = answers?.[n]
  if (!a) return <span className="card-meta">–</span>
  return <span style={{ color: a.correct ? OK : BAD, fontWeight: 600 }}><i className={`ph ${a.correct ? 'ph-check' : 'ph-x'}`} /> {a.points}</span>
}

/** The end of a duel as I see it: who won, both scores, and every question with what each of us got. */
function DuelResult({ d }: { d: ArenaDuel }) {
  const { t } = useI18n()
  const mine = tally(d.my_answers)
  const theirs = tally(d.their_answers)
  const head = d.status === 'done' ? t(`arena.res.${d.result}` as Key) : d.status === 'waiting' ? t('arena.sent', { name: d.other.name }) : d.status === 'expired' ? t('arena.expired') : t('arena.declined')
  return (
    <>
      <div className="card elev-sm" data-duel-result={d.result ?? d.status} style={{ padding: 24, gap: 12, alignItems: 'center', textAlign: 'center' }}>
        {d.result === 'win' && <i className="ph ph-trophy" style={{ fontSize: 44, color: A }} />}
        <div style={{ fontSize: 26, fontWeight: 600, color: d.result === 'win' ? OK : d.result === 'loss' ? BAD : undefined }}>{head}</div>
        <div style={{ display: 'flex', gap: 32, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
          <div><div style={{ fontSize: 30, fontWeight: 600 }}>{d.my_score ?? 0}</div><div className="card-meta">{t('arena.you')} · {t('arena.rightOf', { n: mine.right, s: mine.seconds })}</div></div>
          <div className="card-meta">vs</div>
          <div><div style={{ fontSize: 30, fontWeight: 600 }}>{d.their_score ?? '?'}</div><div className="card-meta">{d.other.name}{d.their_score !== null ? ` · ${t('arena.rightOf', { n: theirs.right, s: theirs.seconds })}` : ''}</div></div>
        </div>
        {d.status === 'waiting' && <p className="card-meta" style={{ margin: 0 }}>{t('arena.sentHelp', { h: hoursLeft(d.expires_at) })}</p>}
        {d.status === 'done' && d.result !== 'draw' && d.my_score === d.their_score && <p className="card-meta" data-duel-tie style={{ margin: 0 }}>{t(mine.right !== theirs.right ? 'arena.tieRight' : 'arena.tieTime')}</p>}
      </div>
      {d.questions && (
        <div className="card elev-sm" style={{ padding: 18, gap: 2 }} data-duel-review>
          <div style={{ fontSize: 16, fontWeight: 500, marginBottom: 4 }}>{t('arena.review')}</div>
          {d.questions.map((q, i) => (
            <div key={i} style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '8px 0', borderTop: '1px solid var(--color-divider)' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 500 }}>{q.word}</div>
                <div className="card-meta" style={{ overflowWrap: 'anywhere' }}>{q.kind === 'word' ? q.prompt : q.options[q.answer]}</div>
              </div>
              <div style={{ width: 64, textAlign: 'right' }}><Marks answers={d.my_answers} n={i} /></div>
              <div style={{ width: 64, textAlign: 'right' }}><Marks answers={d.their_answers} n={i} /></div>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

const UNIT: Record<BoardBy, Key> = { week: 'arena.unitXp', total: 'arena.unitXp', streak: 'arena.unitDays', wins: 'arena.unitWins' }

/** The leaderboard: me and my friends by this week's XP (or all-time XP, the streak, duels won), and last week's winner. */
export function Board({ backend, go }: { backend: Backend; go: Go }) {
  const { t, locale } = useI18n()
  const problem = useProblem()
  const [by, setBy] = useState<BoardBy>('week')
  const board = useLoad(() => backend.board(by))
  useEffect(() => board.reload(), [by]) // eslint-disable-line react-hooks/exhaustive-deps
  const b = board.data
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }} data-board>
      <FeatureHeading icon="ranking" tone="peach"><h1>{t('nav.board')}</h1></FeatureHeading>
      <Segmented label={t('nav.board')} value={by} onChange={setBy} wrap options={(['week', 'total', 'streak', 'wins'] as const).map((k) => ({ value: k, label: t(`arena.by.${k}` as Key) }))} />
      {!b || b.by !== by ? (
        <Pending error={board.error && problem(new Error(board.error))} reload={board.reload} />
      ) : (
        <>
          {b.last_week && (
            <div className="card" data-last-week style={{ padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12, boxShadow: `inset 0 0 0 1px ${A}` }}>
              <i className="ph ph-crown" style={{ fontSize: 26, color: A }} />
              <span>{t('arena.lastWeek', { name: b.last_week.name, n: b.last_week.value.toLocaleString(locale) })}</span>
            </div>
          )}
          <div className="card elev-sm" style={{ padding: 8, gap: 0 }}>
            {b.rows.map((r) => (
              <div key={r.id} data-board-row={r.rank} data-me={r.me} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', borderRadius: 12, background: r.me ? 'color-mix(in srgb, var(--color-accent) 12%, transparent)' : undefined }}>
                <span style={{ width: 28, textAlign: 'center', fontWeight: 700, fontSize: r.rank <= 3 ? 20 : 15, color: r.rank <= 3 ? A : 'var(--color-neutral-400)' }}>{r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : r.rank}</span>
                <div style={{ flex: 1, minWidth: 0 }}><Who p={r} sub={r.me ? t('arena.you') : undefined} /></div>
                <span style={{ fontWeight: 600 }}>{r.value.toLocaleString(locale)} <span className="card-meta">{t(UNIT[by])}</span></span>
              </div>
            ))}
          </div>
          {b.rows.length <= 1 && (
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="card-meta">{t('arena.boardAlone')}</span>
              <button type="button" className="btn btn-secondary" onClick={() => go('friends')}><i className="ph ph-user-plus" />{t('arena.addFriends')}</button>
            </div>
          )}
          <p className="card-meta" style={{ margin: 0 }}>{t('arena.boardHelp')}</p>
        </>
      )}
    </div>
  )
}

/** Friends: my invite code and link, adding someone by theirs (an invite link opens this with it filled in), requests, and my friends. */
export function Friends({ backend, sub, onSub, openDuel }: { backend: Backend; sub: string | null; onSub: (s: string | null) => void; openDuel: (id: number) => void }) {
  const { t } = useI18n()
  const problem = useProblem()
  const info = useLoad(() => backend.arena())
  const [code, setCode] = useState(() => (sub?.startsWith('add/') ? sub.slice(4).toUpperCase() : ''))
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [challenging, setChallenging] = useState<ArenaFriend | null>(null)
  const [removing, setRemoving] = useState<ArenaFriend | null>(null)

  const act = async (job: () => Promise<unknown>, ok?: string) => {
    setBusy(true)
    setNote(null)
    try {
      await job()
      if (ok) setNote({ ok: true, text: ok })
      info.reload()
    } catch (e) {
      setNote({ ok: false, text: problem(e) })
    } finally {
      setBusy(false)
    }
  }
  const add = () => {
    const c = codeFrom(code)
    if (!c) return setNote({ ok: false, text: t('arena.err.code_unknown') })
    act(async () => {
      const r = await backend.addFriend(c)
      setCode('')
      if (sub) onSub(null)
      setNote({ ok: true, text: t(r.status === 'accepted' ? 'arena.nowFriends' : 'arena.requestSent', { name: r.friend.name }) })
    })
  }

  if (!info.data) return info.error.includes('arena_offline') ? <p className="card-meta">{t('arena.offline')}</p> : <Pending error={info.error && problem(new Error(info.error))} reload={info.reload} />
  const a = info.data
  const link = inviteLink(window.location.origin, a.code)
  const copy = async () => {
    try {
      if (navigator.share && /Mobi|Android/i.test(navigator.userAgent)) await navigator.share({ title: 'Parlavo', text: t('arena.shareText', { code: a.code }), url: link })
      else await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch { /* the learner closed the share sheet, or copying is not allowed: the link is on the page to copy by hand */ }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }} data-friends>
      <FeatureHeading icon="users-three" tone="peach"><h1>{t('nav.friends')}</h1></FeatureHeading>
      <div className="card elev-sm arena-overview" style={{ padding: 20, gap: 12 }}>
        <div className="card-meta">{t('arena.myCode')}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <span data-my-code style={{ fontSize: 32, fontWeight: 600, letterSpacing: '.12em', fontFamily: 'var(--font-mono, monospace)' }}>{a.code}</span>
          <button type="button" className="btn btn-primary" data-copy-link onClick={copy}><i className={`ph ${copied ? 'ph-check' : 'ph-share-network'}`} />{copied ? t('arena.copied') : t('arena.shareLink')}</button>
          <button type="button" className="btn btn-ghost" data-new-code disabled={busy} onClick={() => act(() => backend.arenaNewCode(), t('arena.codeChanged'))}>{t('arena.newCode')}</button>
        </div>
        <div className="card-meta" style={{ overflowWrap: 'anywhere' }}>{link}</div>
      </div>

      <div className="card elev-sm" style={{ padding: 20, gap: 10 }}>
        <label htmlFor="fr-code" style={{ fontWeight: 500 }}>{t('arena.addTitle')}<Req /></label>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input id="fr-code" className="input" data-friend-code value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder={t('arena.codePh')} style={{ flex: 1, minWidth: 180, textTransform: 'uppercase' }} />
          <button type="button" className="btn btn-primary" data-friend-add disabled={busy || !code.trim()} onClick={add}><i className="ph ph-user-plus" />{t('arena.send')}</button>
        </div>
        {note && <p role="status" data-friend-note style={{ margin: 0, fontSize: 13, color: note.ok ? OK : BAD }}>{note.text}</p>}
      </div>

      {a.requests_in.length > 0 && (
        <div className="card elev-sm" style={{ padding: 18, gap: 2 }} data-requests-in>
          <div style={{ fontSize: 16, fontWeight: 500, marginBottom: 4 }}>{t('arena.requestsIn')}</div>
          {a.requests_in.map((f) => (
            <div key={f.friendship} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: '1px solid var(--color-divider)' }}>
              <div style={{ flex: 1, minWidth: 0 }}><Who p={f} /></div>
              <button type="button" className="btn btn-primary" data-accept disabled={busy} onClick={() => act(() => backend.acceptFriend(f.friendship), t('arena.nowFriends', { name: f.name }))} style={{ padding: '4px 14px' }}>{t('arena.accept')}</button>
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => act(() => backend.removeFriend(f.friendship))} style={{ padding: '4px 10px' }}>{t('arena.decline')}</button>
            </div>
          ))}
        </div>
      )}

      <div className="card elev-sm" style={{ padding: 18, gap: 2 }} data-friend-list>
        <div style={{ fontSize: 16, fontWeight: 500, marginBottom: 4 }}>{t('arena.friendsTitle', { n: a.friends.length })}</div>
        {a.friends.length === 0 && <p className="card-meta" style={{ margin: '4px 0' }}>{t('arena.friendsEmpty')}</p>}
        {a.friends.map((f) => (
          <div key={f.friendship} data-friend={f.name} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: '1px solid var(--color-divider)' }}>
            <div style={{ flex: 1, minWidth: 0 }}><Who p={f} /></div>
            <button type="button" className="btn btn-secondary" data-friend-challenge onClick={() => setChallenging(f)} style={{ padding: '4px 12px' }}><i className="ph ph-sword" />{t('arena.challengeShort')}</button>
            <button type="button" className="btn btn-ghost" aria-label={t('arena.unfriend')} title={t('arena.unfriend')} onClick={() => setRemoving(f)} style={{ padding: 6 }}><i className="ph ph-user-minus" /></button>
          </div>
        ))}
        {a.requests_out.map((f) => (
          <div key={f.friendship} data-request-out style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: '1px solid var(--color-divider)', opacity: 0.75 }}>
            <div style={{ flex: 1, minWidth: 0 }}><Who p={f} sub={t('arena.pending')} /></div>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => act(() => backend.removeFriend(f.friendship))} style={{ padding: '4px 10px' }}>{t('arena.cancel')}</button>
          </div>
        ))}
      </div>
      <p className="card-meta" style={{ margin: 0 }}>{t('arena.privacy')}</p>

      {challenging && <ChallengeModal info={a} friend={challenging} backend={backend} onClose={() => setChallenging(null)} onStart={(d) => (setChallenging(null), openDuel(d.id))} />}
      {removing && (
        <Modal title={t('arena.unfriend')} onClose={() => setRemoving(null)} width={400}>
          <p style={{ marginTop: 0 }}>{t('arena.unfriendAsk', { name: removing.name })}</p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-primary" data-unfriend-yes onClick={() => (act(() => backend.removeFriend(removing.friendship)), setRemoving(null))}>{t('arena.unfriend')}</button>
            <button type="button" className="btn btn-ghost" onClick={() => setRemoving(null)}>{t('arena.cancel')}</button>
          </div>
        </Modal>
      )}
    </div>
  )
}

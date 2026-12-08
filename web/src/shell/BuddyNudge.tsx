import { useCallback, useEffect, useRef, useState } from 'react'
import type { Backend } from '../backend'
import { VOCAB_CHANGED } from '../backend'
import { useI18n, type Key } from '../i18n'
import { useBuddyWalk } from '../profile/useBuddyWalk'
import { say as speak } from './nudgeBus'
import Mascot from '../profile/Mascot'
import type { MascotId } from '../profile/mascots'
import type { Settings, VocabProgress } from '../types'
import { markSeen, NUDGE_TEST, pickNudge, seenIds, variant, type Nudge } from './nudgeLines'
import { localDay, type Screen } from './notifications'

const SHOW_MS = 20_000 // how long a line stays
const FIRST_MS = 4_000 // after opening the app, before the first line
const GAP_MS = 3 * 60_000 // a plain nudge waits this long after the last line; cheers do not wait

/** The study buddy speaking up on its own: a small bubble that nudges the learner to study and cheers what they just did. Each line
 *  is said once (a day's worth at most), never over a conversation or the onboarding, and it goes by itself or on a tap. */
export default function BuddyNudge({ backend, buddy, settings, goto }: { backend: Backend; buddy: MascotId; settings: Pick<Settings, 'mascot_on' | 'nudge_on'>; goto: (s: Screen) => void }) {
  const { t } = useI18n()
  const on = settings.nudge_on !== false // on unless turned off
  const walks = useBuddyWalk(settings, () => undefined).on // the walking buddy says it over its head; without one it is a bubble in the corner
  const [progress, setProgress] = useState<VocabProgress | null>(null)
  const [due, setDue] = useState(0)
  const [say, setSay] = useState<Nudge | null>(null)
  const last = useRef(0) // when the buddy last spoke
  const opened = useRef(0)

  const load = useCallback(() => {
    backend.vocabProgress().then(setProgress, () => undefined)
    backend.vocab().then((v) => setDue(v.due_now), () => undefined)
  }, [backend])
  useEffect(() => {
    opened.current = Date.now()
    load()
    window.addEventListener(VOCAB_CHANGED, load) // a word was reviewed: the goal may be near, or reached
    window.addEventListener('focus', load) // back to the tab after a while
    return () => {
      window.removeEventListener(VOCAB_CHANGED, load)
      window.removeEventListener('focus', load)
    }
  }, [load])

  // "try it now" in Settings: say what fits this moment (or a plain hello), even if it was said already
  const latest = useRef({ progress, due })
  useEffect(() => { latest.current = { progress, due } })
  useEffect(() => {
    const hear = () => {
      const { progress: p, due: d } = latest.current
      const hour = new Date().getHours()
      const fit = pickNudge({ progress: p, due: d, hour, day: localDay() }) ?? pickNudge({ progress: { ...(p ?? { goal: 5, today: 0, done: false, streak: 0, longest: 0, at_risk: false, week: [] }), goal: p?.goal || 5, today: 0, done: false }, due: 0, hour, day: localDay() })
      if (!fit) return
      last.current = Date.now()
      setSay(fit)
    }
    window.addEventListener(NUDGE_TEST, hear)
    return () => window.removeEventListener(NUDGE_TEST, hear)
  }, [])

  // pick a line whenever the numbers change, and once more when the waiting time is over
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (say || !on) return
    const n = pickNudge({ progress, due, hour: new Date().getHours(), day: localDay() })
    if (!n || seenIds().includes(n.id)) return
    const wait = Math.max(n.cheer ? 600 : 0, opened.current + FIRST_MS - Date.now(), n.cheer ? 0 : last.current + GAP_MS - Date.now())
    const id = window.setTimeout(() => {
      markSeen(n.id)
      last.current = Date.now()
      setSay(n)
    }, wait)
    return () => window.clearTimeout(id)
  }, [progress, due, say, tick, on])

  useEffect(() => {
    if (!say) return
    const id = window.setTimeout(() => (setSay(null), setTick((x) => x + 1)), SHOW_MS)
    return () => window.clearTimeout(id)
  }, [say])

  const close = () => (setSay(null), setTick((x) => x + 1))
  const text = say ? t(`${say.text}.${buddy}.${variant(say.id)}` as Key, { n: say.n ?? 0 }) : ''
  const go = () => (say && goto(say.to), close())
  const shown = !!say && on
  useEffect(() => {
    if (!shown || !say || !walks) return
    speak({ nudge: say, text, go, close })
    return () => speak(null)
  })

  if (!shown || walks) return null
  return (
    <div className="nudge" role="status" aria-live="polite" data-buddy-nudge={say.text} data-cheer={say.cheer}>
      <span className="nudge-face"><Mascot id={buddy} size={44} /></span>
      <button type="button" className="nudge-text" data-nudge-go onClick={go}>{text}</button>
      <button type="button" className="nudge-x" data-nudge-close aria-label={t('common.close')} onClick={close}><i className="ph ph-x" /></button>
    </div>
  )
}

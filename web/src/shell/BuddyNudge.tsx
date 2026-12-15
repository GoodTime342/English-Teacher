import { useCallback, useEffect, useRef, useState } from 'react'
import type { Backend } from '../backend'
import { VOCAB_CHANGED } from '../backend'
import { useI18n, type Key } from '../i18n'
import { useBuddyWalk } from '../profile/useBuddyWalk'
import Mascot from '../profile/Mascot'
import MascotRoamer from '../profile/MascotRoamer'
import type { MascotId } from '../profile/mascots'
import type { Settings, VocabProgress } from '../types'
import type { Speech } from './NudgeBubble'
import { helloNudge, markSeen, NUDGE_TEST, pickNudge, seenIds, variant, type Nudge } from './nudgeLines'
import { localDay, type Screen } from './notifications'

const SHOW_MS = 20_000 // how long a line stays
const FIRST_MS = 4_000 // after opening the app, before the first line
const GAP_MS = 3 * 60_000 // a plain nudge waits this long after the last line; cheers do not wait

type Line = { kind: 'nudge'; nudge: Nudge; requested?: boolean } | { kind: 'guide' }

/** The study buddy's timed reminders and the two lines learners can request directly. */
export default function BuddyNudge({ backend, buddy, settings, goto, onGuide }: { backend: Backend; buddy: MascotId; settings: Pick<Settings, 'mascot_on' | 'nudge_on'>; goto: (s: Screen) => void; onGuide: () => void }) {
  const { t } = useI18n()
  const on = settings.nudge_on !== false // on unless turned off
  const { on: walks, narrow } = useBuddyWalk(settings, () => undefined)
  const [progress, setProgress] = useState<VocabProgress | null>(null)
  const [due, setDue] = useState(0)
  const [line, setLine] = useState<Line | null>(null)
  const guideNext = useRef(false)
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

  const currentNudge = useCallback(() => {
    const hour = new Date().getHours()
    const day = localDay()
    return pickNudge({ progress, due, hour, day }) ?? helloNudge(hour, day, progress?.goal || 5)
  }, [progress, due])

  const showNudge = useCallback((nudge: Nudge) => {
    last.current = Date.now()
    setLine({ kind: 'nudge', nudge, requested: true })
  }, [])

  useEffect(() => {
    const hear = () => showNudge(currentNudge())
    window.addEventListener(NUDGE_TEST, hear)
    return () => window.removeEventListener(NUDGE_TEST, hear)
  }, [currentNudge, showNudge])

  useEffect(() => {
    if (line || !on) return
    const n = pickNudge({ progress, due, hour: new Date().getHours(), day: localDay() })
    if (!n || seenIds().includes(n.id)) return
    const wait = Math.max(n.cheer ? 600 : 0, opened.current + FIRST_MS - Date.now(), n.cheer ? 0 : last.current + GAP_MS - Date.now())
    const id = window.setTimeout(() => {
      markSeen(n.id)
      last.current = Date.now()
      setLine({ kind: 'nudge', nudge: n })
    }, wait)
    return () => window.clearTimeout(id)
  }, [progress, due, line, on])

  useEffect(() => {
    if (!line) return
    const id = window.setTimeout(() => setLine(null), SHOW_MS)
    return () => window.clearTimeout(id)
  }, [line])

  const talk = () => {
    if (guideNext.current) {
      setLine({ kind: 'guide' })
    } else {
      const nudge = line?.kind === 'nudge' ? line.nudge : currentNudge()
      markSeen(nudge.id)
      showNudge(nudge)
    }
    guideNext.current = !guideNext.current
  }

  const close = () => setLine(null)
  let speech: Speech | null = null
  if (line?.kind === 'guide') {
    speech = { kind: 'guide', text: t('look.buddyHelp'), go: () => { close(); onGuide() }, close }
  } else if (line?.kind === 'nudge' && (on || line.requested)) {
    const { nudge } = line
    const text = t(`${nudge.text}.${buddy}.${variant(nudge.id)}` as Key, { n: nudge.n ?? 0 })
    speech = { kind: 'nudge', nudge, text, go: () => { close(); goto(nudge.to) }, close }
  }

  if (walks) return <MascotRoamer id={buddy} size={narrow ? 56 : 72} speech={speech} onTalk={talk} />
  if (speech?.kind !== 'nudge') return null

  return (
    <div className="nudge" role="status" aria-live="polite" data-buddy-nudge={speech.nudge.text} data-cheer={speech.nudge.cheer}>
      <span className="nudge-face"><Mascot id={buddy} size={44} /></span>
      <button type="button" className="nudge-text" data-nudge-go onClick={speech.go}>{speech.text}</button>
      <button type="button" className="nudge-x" data-nudge-close aria-label={t('common.close')} onClick={speech.close}><i className="ph ph-x" /></button>
    </div>
  )
}

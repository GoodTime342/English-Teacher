import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLatest } from '../ui/hooks'
import { useI18n, type Key } from '../i18n'
import type { PageId } from '../shell/navGroups'
import { placeCard, type Box } from './tourPlace'

type Step = { id: string; page?: PageId; target?: string; title: Key; text: Key }

// The places a new learner needs first; the rest they find on their own, or ask Emma (the last step points at her button).
const TOUR: Step[] = [
  { id: 'hi', page: 'home', title: 'tour.hiT', text: 'tour.hi' },
  { id: 'speak', page: 'scen', target: '[data-nav="speak"]', title: 'tour.speakT', text: 'tour.speak' },
  { id: 'vocab', page: 'vocab', target: '[data-nav="vocab"]', title: 'tour.vocabT', text: 'tour.vocab' },
  { id: 'pron', page: 'pron', target: '[data-page-tabs]', title: 'tour.pronT', text: 'tour.pron' },
  { id: 'ask', page: 'home', target: '[data-fab="chat"]', title: 'tour.askT', text: 'tour.ask' },
]

const CARD_W = 320
const PAD = 6 // room around the highlighted thing

/** A short guided tour: the page dims, one thing at a time is lit with a card beside it. Shown once after onboarding, and again from
 *  Settings. It opens the page each step is about, so the learner sees it; closing it goes back home. */
export default function GuideTour({ go, onClose }: { go: (page: PageId) => void; onClose: () => void }) {
  const { t } = useI18n()
  const [i, setI] = useState(0)
  const [box, setBox] = useState<Box | null>(null)
  const [view, setView] = useState({ width: window.innerWidth, height: window.innerHeight })
  const [cardH, setCardH] = useState(200)
  const card = useRef<HTMLDivElement>(null)
  const step = TOUR[i]
  const last = i === TOUR.length - 1

  const goTo = useLatest(go)
  const close = useCallback(() => (goTo.current('home'), onClose()), [goTo, onClose])

  useEffect(() => {
    if (step.page) goTo.current(step.page)
  }, [step, goTo])

  // Find the target once the page has drawn it (a few frames after the page changed), and follow it when the window changes.
  useLayoutEffect(() => {
    let frame = 0
    let tries = 0
    const measure = () => {
      setView({ width: window.innerWidth, height: window.innerHeight })
      const el = step.target ? document.querySelector(step.target) : null
      const r = el?.getBoundingClientRect()
      setBox(r && r.width ? { left: r.left, top: r.top, width: r.width, height: r.height } : null)
      if (step.target && !r?.width && tries++ < 30) frame = requestAnimationFrame(measure)
    }
    measure()
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => (cancelAnimationFrame(frame), window.removeEventListener('resize', measure), window.removeEventListener('scroll', measure, true))
  }, [step])

  useLayoutEffect(() => {
    if (card.current) setCardH(card.current.offsetHeight)
  }, [i, box, t])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
      if (e.key === 'ArrowRight' && !last) setI(i + 1)
      if (e.key === 'ArrowLeft' && i > 0) setI(i - 1)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [i, last, close])

  const width = Math.min(CARD_W, view.width - 24)
  const lit = box && { left: box.left - PAD, top: box.top - PAD, width: box.width + PAD * 2, height: box.height + PAD * 2 }
  const at = placeCard(lit, { width, height: cardH }, view)
  const askEmma = () => {
    close()
    setTimeout(() => (document.querySelector('[data-fab="chat"]') as HTMLButtonElement | null)?.click(), 50)
  }

  return (
    <div data-tour={step.id} role="dialog" aria-modal="true" aria-labelledby="tour-title" style={{ position: 'fixed', inset: 0, zIndex: 100 }}>
      {lit ? (
        <div aria-hidden style={{ position: 'fixed', ...lit, borderRadius: 14, boxShadow: '0 0 0 9999px rgba(20, 14, 10, .62), 0 0 0 2px var(--color-accent)', transition: 'all .25s ease', pointerEvents: 'none' }} />
      ) : (
        <div aria-hidden style={{ position: 'fixed', inset: 0, background: 'rgba(20, 14, 10, .62)' }} />
      )}
      <div ref={card} className="card elev-md" style={{ position: 'fixed', left: at.left, top: at.top, width, padding: 18, gap: 10, transition: 'left .25s ease, top .25s ease' }}>
        <div className="card-meta" data-tour-count>{t('tour.count', { n: i + 1, total: TOUR.length })}</div>
        <div id="tour-title" style={{ fontSize: 17, fontWeight: 600 }}>{t(step.title)}</div>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>{t(step.text)}</p>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 4 }}>
          {last ? (
            <>
              <button type="button" className="btn btn-primary" data-tour-ask onClick={askEmma}><i className="ph ph-chat-circle-dots" />{t('tour.askBtn')}</button>
              <button type="button" className="btn btn-secondary" data-tour-done onClick={close}>{t('tour.done')}</button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-primary" data-tour-next onClick={() => setI(i + 1)} autoFocus>{t('tour.next')} <i className="ph ph-arrow-right" /></button>
              {i > 0 && <button type="button" className="btn btn-ghost" onClick={() => setI(i - 1)}>{t('common.back')}</button>}
              <button type="button" className="btn btn-ghost" data-tour-skip onClick={close} style={{ marginLeft: 'auto' }}>{t('tour.skip')}</button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

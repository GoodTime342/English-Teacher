import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import Mascot from './Mascot'
import NudgeBubble, { type Edge, type Speech } from '../shell/NudgeBubble'
import { useI18n } from '../i18n'
import { bounceStep, bounds, DRAG_THRESHOLD, FLING_STOP_SPEED, flingVelocity, nextClearSpot, nextSpot, RELEASE_WINDOW_MS, walkSeconds, type Area, type MascotId, type PointerSample, type Spot } from './mascots'
import { contentBoxes } from './pageContent'

const PAUSE_MS: [number, number] = [2500, 6500] // how long it rests between walks
const PARK_MS = 30_000
type Grab = { pointerId: number; start: Spot; offset: Spot; samples: PointerSample[]; moved: boolean }
type Motion = { reset: (position?: Spot) => void; fling: (velocity: Spot) => void; syncPause: () => void }

function recordPointer(samples: PointerSample[], { clientX: x, clientY: y, timeStamp: time }: Pick<PointerEvent, 'clientX' | 'clientY' | 'timeStamp'>) {
  const previous = samples.at(-1)
  if (previous && (time < previous.time || Math.hypot(x - previous.x, y - previous.y) < 3)) return
  samples.push({ x, y, time })
}

/** The chosen study buddy roams the empty parts of the workspace, off the words, pictures and controls, while leaving the navigation and launcher clear. */
export default function MascotRoamer({ id, size, speech, onTalk }: { id: MascotId; size: number; speech: Speech | null; onTalk: () => void }) {
  const { t } = useI18n()
  const region = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [walking, setWalking] = useState(false)
  const [facingLeft, setFacingLeft] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [grabbing, setGrabbing] = useState(false)
  const [flinging, setFlinging] = useState(false)
  const grab = useRef<Grab | null>(null)
  const suppressClick = useRef(false)
  const parkedUntil = useRef(0)
  const paused = useRef(false)
  const controls = useRef<Motion | null>(null)
  const [edge, setEdge] = useState<Edge>({ v: 'above', h: 'center' })
  const shouldPause = hovered || focused || grabbing || !!speech

  useLayoutEffect(() => {
    const el = box.current
    const track = region.current
    if (!el || !track) return
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const area = (): Area => ({ width: track.clientWidth, height: track.clientHeight, size, top: 0, right: 0, bottom: 0, left: 0 })
    let spot: Spot = nextSpot(Math.random, area(), { x: -999, y: -999 })
    const place = (s: Spot, seconds: number) => {
      el.style.transition = seconds ? `transform ${seconds}s linear` : 'none'
      el.style.transform = `translate(${s.x}px, ${s.y}px)`
    }
    const settle = (s: Spot) => {
      const bubbleOverhang = (Math.min(250, window.innerWidth * 0.7) - size) / 2
      const next: Edge = {
        v: s.y >= 100 ? 'above' : 'below',
        h: s.x < bubbleOverhang ? 'start' : s.x + size + bubbleOverhang > track.clientWidth ? 'end' : 'center',
      }
      setEdge((previous) => (previous.v === next.v && previous.h === next.h ? previous : next))
    }
    place(spot, 0)
    settle(spot)
    setWalking(false)
    setFlinging(false)

    let rest: number | undefined
    let arrive: number | undefined
    let frame: number | undefined
    const go = () => {
      const to = nextClearSpot(Math.random, area(), spot, contentBoxes(track))
      if (!to) {
        rest = window.setTimeout(go, PAUSE_MS[1]) // no empty place to walk to now: look again later, the page may have changed
        return
      }
      const seconds = walkSeconds(spot, to)
      setFacingLeft(to.x < spot.x)
      setWalking(true)
      place(to, seconds)
      spot = to
      arrive = window.setTimeout(() => {
        settle(to)
        setWalking(false)
        rest = window.setTimeout(go, PAUSE_MS[0] + Math.random() * (PAUSE_MS[1] - PAUSE_MS[0]))
      }, seconds * 1000)
    }
    const schedule = (delay: number) => {
      if (motion.matches || paused.current) return
      rest = window.setTimeout(go, Math.max(delay, parkedUntil.current - performance.now()))
    }
    schedule(1200)
    const stopFling = () => {
      if (frame === undefined) return
      window.cancelAnimationFrame(frame)
      frame = undefined
      el.style.removeProperty('--mascot-fling-tilt')
      parkedUntil.current = performance.now() + PARK_MS
      setFlinging(false)
    }
    const reset = (position?: Spot) => {
      window.clearTimeout(rest)
      window.clearTimeout(arrive)
      stopFling()
      // Keep the current point when stopping an in-progress walk, clamped to the resized track.
      if (!position) {
        const matrix = new DOMMatrixReadOnly(getComputedStyle(el).transform)
        position = { x: matrix.m41, y: matrix.m42 }
      }
      const { x, y } = position
      const { minX, minY, maxX, maxY } = bounds(area())
      spot = { x: Math.max(minX, Math.min(x, maxX)), y: Math.max(minY, Math.min(y, maxY)) }
      setWalking(false)
      place(spot, 0)
      settle(spot)
      schedule(1500)
    }
    const fling = (velocity: Spot) => {
      const reduced = motion.matches
      window.clearTimeout(rest)
      window.clearTimeout(arrive)
      const limits = bounds(area())
      const startTime = performance.now()
      let lastTime = startTime
      if (reduced) {
        // Keep deliberate throws available with less travel and no tilt.
        const scale = Math.min(1, 440 / Math.hypot(velocity.x, velocity.y))
        velocity = { x: velocity.x * scale, y: velocity.y * scale }
      }
      const tick = (time: number) => {
        const seconds = Math.max(0, Math.min(0.05, (time - lastTime) / 1000))
        lastTime = time
        const next = bounceStep(spot, velocity, limits, seconds)
        spot = next.position
        velocity = next.velocity
        place(spot, 0)
        settle(spot)
        if (!reduced) {
          const tilt = Math.max(-14, Math.min(14, velocity.x / 100))
          el.style.setProperty('--mascot-fling-tilt', `rotate(${tilt}deg)`)
        }
        if ((reduced && time - startTime >= 320) || Math.hypot(velocity.x, velocity.y) <= FLING_STOP_SPEED) {
          stopFling()
          schedule(1500)
        } else {
          frame = window.requestAnimationFrame(tick)
        }
      }
      setFlinging(true)
      frame = window.requestAnimationFrame(tick)
    }
    controls.current = { reset, fling, syncPause: () => { if (frame === undefined) reset() } }
    // The track can also resize when the mobile navigation gains a second row.
    let previous = track.getBoundingClientRect()
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width === previous.width && height === previous.height) return
      previous = entry.contentRect
      reset()
    })
    observer.observe(track)
    const resetForMotion = () => reset()
    motion.addEventListener('change', resetForMotion)
    return () => {
      controls.current = null
      window.clearTimeout(rest)
      window.clearTimeout(arrive)
      if (frame !== undefined) window.cancelAnimationFrame(frame)
      el.style.removeProperty('--mascot-fling-tilt')
      observer.disconnect()
      motion.removeEventListener('change', resetForMotion)
    }
  }, [id, size])

  useLayoutEffect(() => {
    if (paused.current === shouldPause) return
    paused.current = shouldPause
    controls.current?.syncPause()
  }, [shouldPause])

  const startGrab = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || !e.isPrimary || grab.current) return
    const { left, top } = e.currentTarget.getBoundingClientRect()
    const start = { x: e.clientX, y: e.clientY }
    grab.current = {
      pointerId: e.pointerId,
      start,
      offset: { x: e.clientX - left, y: e.clientY - top },
      samples: [{ ...start, time: e.timeStamp }],
      moved: false,
    }
    suppressClick.current = false
    controls.current?.reset()
    e.currentTarget.setPointerCapture(e.pointerId)
    setGrabbing(true)
  }

  const moveGrab = (e: PointerEvent<HTMLButtonElement>) => {
    const active = grab.current
    const track = region.current
    if (!track || !active || active.pointerId !== e.pointerId) return
    for (const sample of e.nativeEvent.getCoalescedEvents?.() ?? []) recordPointer(active.samples, sample)
    recordPointer(active.samples, e)
    while (active.samples.length > 2 && e.timeStamp - active.samples[1].time > RELEASE_WINDOW_MS) active.samples.shift()
    active.moved ||= Math.hypot(e.clientX - active.start.x, e.clientY - active.start.y) >= DRAG_THRESHOLD
      || active.samples.some((point) => Math.hypot(point.x - active.start.x, point.y - active.start.y) >= DRAG_THRESHOLD)
    if (!active.moved) return
    const { left, top } = track.getBoundingClientRect()
    controls.current?.reset({ x: e.clientX - left - active.offset.x, y: e.clientY - top - active.offset.y })
  }

  const endGrab = (e: PointerEvent<HTMLButtonElement>) => {
    const active = grab.current
    if (!active || active.pointerId !== e.pointerId) return
    grab.current = null
    suppressClick.current = active.moved
    if (active.moved) parkedUntil.current = performance.now() + PARK_MS
    setGrabbing(false)
    if (active.moved && e.type === 'pointerup') {
      const velocity = flingVelocity(active.samples, e.timeStamp)
      if (velocity) controls.current?.fling(velocity)
    }
  }

  return (
    <div ref={region} className="mascot-roamer" data-mascot-roamer>
      <span className="sr-only" role="status">{speech?.text}</span>
      <div ref={box} data-mascot={id} data-walking={walking} data-flinging={flinging} style={{ position: 'absolute', left: 0, top: 0, width: size, height: size, willChange: 'transform' }}>
        <button
          type="button"
          className="mascot-trigger"
          data-buddy-talk
          data-grabbing={grabbing}
          aria-label={t('look.buddyTalk')}
          onClick={(e) => {
            if (e.detail !== 0 && suppressClick.current) return
            if (flinging) controls.current?.reset()
            onTalk()
          }}
          // A quick throw leaves the button before the capture starts: the browser would then drag the picture or link behind it, and cancel ours.
          onMouseDown={(e) => e.preventDefault()}
          onPointerDown={startGrab}
          onPointerMove={moveGrab}
          onPointerUp={(e) => { moveGrab(e); endGrab(e) }}
          onPointerCancel={endGrab}
          onLostPointerCapture={endGrab}
          onPointerEnter={(e) => { if (e.pointerType !== 'touch') setHovered(true) }}
          onPointerLeave={() => setHovered(false)}
          onFocus={(e) => setFocused(e.currentTarget.matches(':focus-visible'))}
          onBlur={() => setFocused(false)}
        >
          <span data-facing={facingLeft ? 'left' : 'right'} style={{ transform: facingLeft ? 'scaleX(-1)' : undefined, transition: 'transform .25s' }}>
            <span className={flinging ? 'mascot-fling' : walking ? 'mascot-walk' : 'mascot-idle'}>
              <Mascot id={id} size={size} moving={walking} />
            </span>
          </span>
        </button>
        {speech && <NudgeBubble speech={speech} edge={edge} />}
      </div>
    </div>
  )
}

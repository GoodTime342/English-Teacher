import { useEffect, useRef, useState } from 'react'
import Mascot from './Mascot'
import NudgeBubble, { type Edge } from '../shell/NudgeBubble'
import { useSpeech } from '../shell/nudgeBus'
import { nextSpot, walkSeconds, type Area, type MascotId, type Spot } from './mascots'

const PAUSE_MS: [number, number] = [2500, 6500] // how long it rests between walks

/** The chosen study buddy, walking around the screen while the learner studies. It never takes a click (the page underneath keeps
 *  working), keeps off the side menu and the bottom buttons, and stands still when the device asks for less motion. */
export default function MascotRoamer({ id }: { id: MascotId }) {
  const box = useRef<HTMLDivElement>(null)
  const [walking, setWalking] = useState(false)
  const [facingLeft, setFacingLeft] = useState(false)
  const speech = useSpeech()
  const talking = useRef(false) // it stands still while it speaks
  const [at, setAt] = useState<Spot | null>(null)
  const size = typeof window !== 'undefined' && window.innerWidth < 700 ? 56 : 72

  useEffect(() => {
    const el = box.current
    if (!el) return
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const area = (): Area => {
      const narrow = window.innerWidth < 700
      // desktop: the side menu is 240 px wide; phones: the bottom bar and the round buttons take the bottom
      return { width: window.innerWidth, height: window.innerHeight, size, top: 72, right: narrow ? 12 : 96, bottom: narrow ? 150 : 40, left: narrow ? 12 : 260 }
    }
    let spot: Spot = nextSpot(Math.random, area(), { x: -999, y: -999 })
    const place = (s: Spot, seconds: number) => {
      el.style.transition = seconds ? `transform ${seconds}s linear` : 'none'
      el.style.transform = `translate(${s.x}px, ${s.y}px)`
    }
    place(spot, 0)
    setAt(spot)
    if (calm) return // it stays where it first stood

    let rest: number | undefined
    let arrive: number | undefined
    const go = () => {
      if (talking.current) { rest = window.setTimeout(go, 1000); return } // it speaks: no walking until it has finished
      const to = nextSpot(Math.random, area(), spot)
      const seconds = walkSeconds(spot, to)
      setFacingLeft(to.x < spot.x)
      setWalking(true)
      place(to, seconds)
      spot = to
      arrive = window.setTimeout(() => {
        setAt(to)
        setWalking(false)
        rest = window.setTimeout(go, PAUSE_MS[0] + Math.random() * (PAUSE_MS[1] - PAUSE_MS[0]))
      }, seconds * 1000)
    }
    rest = window.setTimeout(go, 1200)
    const resize = () => {
      // the window changed: stop where it is not allowed to be and stand in a valid place
      window.clearTimeout(rest)
      window.clearTimeout(arrive)
      setWalking(false)
      spot = nextSpot(Math.random, area(), { x: -999, y: -999 })
      place(spot, 0)
      setAt(spot)
      rest = window.setTimeout(go, 1500)
    }
    window.addEventListener('resize', resize)
    return () => {
      window.clearTimeout(rest)
      window.clearTimeout(arrive)
      window.removeEventListener('resize', resize)
    }
  }, [id, size])

  useEffect(() => { talking.current = !!speech }, [speech])
  // the bubble goes on the side with room: above unless the buddy is near the top, and away from the edge it is close to
  const edge: Edge = { v: !at || at.y > 170 ? 'above' : 'below', h: at && at.x < 150 ? 'start' : at && typeof window !== 'undefined' && at.x > window.innerWidth - 190 ? 'end' : 'center' }

  return (
    <div data-mascot-roamer style={{ position: 'fixed', inset: 0, zIndex: 15, pointerEvents: 'none', overflow: 'hidden' }}>
      <div ref={box} data-mascot={id} data-walking={walking} style={{ position: 'absolute', left: 0, top: 0, width: size, height: size, willChange: 'transform' }}>
        <div data-facing={facingLeft ? 'left' : 'right'} style={{ transform: facingLeft ? 'scaleX(-1)' : undefined, transition: 'transform .25s' }}>
          <div className={walking ? 'mascot-walk' : 'mascot-idle'}>
            <Mascot id={id} size={size} moving={walking} />
          </div>
        </div>
        {speech && <NudgeBubble speech={speech} edge={edge} />}
      </div>
    </div>
  )
}

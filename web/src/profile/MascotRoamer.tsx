import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Mascot from './Mascot'
import NudgeBubble, { type Edge } from '../shell/NudgeBubble'
import { useSpeech } from '../shell/nudgeBus'
import { nextSpot, walkSeconds, type Area, type MascotId, type Spot } from './mascots'

const PAUSE_MS: [number, number] = [2500, 6500] // how long it rests between walks

/** The desktop buddy walks within its sidebar slot. The opt-in narrow layout uses the viewport. */
export default function MascotRoamer({ id }: { id: MascotId }) {
  const lane = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [walking, setWalking] = useState(false)
  const [facingLeft, setFacingLeft] = useState(false)
  const speech = useSpeech()
  const talking = useRef(false) // it stands still while it speaks
  const [at, setAt] = useState<Spot | null>(null)
  const size = 56

  useLayoutEffect(() => {
    const el = box.current
    const track = lane.current
    if (!el || !track) return
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const docked = () => window.innerWidth >= 961
    const area = (): Area => {
      if (docked()) {
        return { width: track.clientWidth, height: track.clientHeight, size, top: 4, right: 44, bottom: 2, left: 44 }
      }
      return { width: window.innerWidth, height: window.innerHeight, size, top: 112, right: 12, bottom: 150, left: 12 }
    }
    let spot: Spot = nextSpot(Math.random, area(), { x: -999, y: -999 })
    const place = (s: Spot, seconds: number) => {
      el.style.transition = seconds ? `transform ${seconds}s linear` : 'none'
      el.style.transform = `translate(${s.x}px, ${s.y}px)`
    }
    place(spot, 0)
    setAt(spot)

    let rest: number | undefined
    let arrive: number | undefined
    const go = () => {
      if (talking.current) { rest = window.setTimeout(go, 1000); return } // it speaks: no walking until it has finished
      const to = nextSpot(Math.random, area(), spot, docked() ? 18 : 140)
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
    if (!calm) rest = window.setTimeout(go, 1200)
    const resize = () => {
      // the window changed: stop where it is not allowed to be and stand in a valid place
      window.clearTimeout(rest)
      window.clearTimeout(arrive)
      setWalking(false)
      spot = nextSpot(Math.random, area(), { x: -999, y: -999 })
      place(spot, 0)
      setAt(spot)
      if (!calm) rest = window.setTimeout(go, 1500)
    }
    window.addEventListener('resize', resize)
    return () => {
      window.clearTimeout(rest)
      window.clearTimeout(arrive)
      window.removeEventListener('resize', resize)
    }
  }, [id])

  useEffect(() => { talking.current = !!speech }, [speech])
  // the bubble goes on the side with room: above unless the buddy is near the top, and away from the edge it is close to
  const inRail = window.innerWidth >= 961
  const edge: Edge = {
    v: inRail || !at || at.y > 170 ? 'above' : 'below',
    h: inRail || !at ? 'center' : at.x < 150 ? 'start' : at.x > window.innerWidth - 190 ? 'end' : 'center',
  }

  return (
    <div ref={lane} className="mascot-roamer" data-mascot-roamer>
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

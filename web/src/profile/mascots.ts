// The study buddies and the profile frames a learner can choose. The ids are saved in the user's settings (`mascot`, `frame`) and
// must match MASCOTS and FRAMES in api/app/schemas.py. Pure helpers, so they are tested on their own (mascots.test.ts).

export const MASCOTS = ['pip', 'olu', 'fenn', 'tilly', 'hedgy'] as const
export type MascotId = (typeof MASCOTS)[number]

export const FRAMES = ['sunny', 'leaf', 'berry', 'sky', 'rainbow', 'dashed', 'gold'] as const
export type FrameId = (typeof FRAMES)[number]

/** What only Premium can pick (the same lists as PREMIUM_MASCOTS and PREMIUM_FRAMES in api/app/schemas.py): pip and the other frames are free. */
export const PREMIUM_MASCOTS: readonly string[] = ['olu', 'fenn', 'tilly', 'hedgy']
export const PREMIUM_FRAMES: readonly string[] = ['gold']
export const needsPremium = (kind: 'mascot' | 'frame', id: string) => (kind === 'mascot' ? PREMIUM_MASCOTS : PREMIUM_FRAMES).includes(id)

export const isMascot = (v: unknown): v is MascotId => typeof v === 'string' && (MASCOTS as readonly string[]).includes(v)
export const isFrame = (v: unknown): v is FrameId => typeof v === 'string' && (FRAMES as readonly string[]).includes(v)

export type Spot = { x: number; y: number }
export type Area = { width: number; height: number; size: number; top: number; right: number; bottom: number; left: number }

/** Pixels per second a buddy walks at. */
export const WALK_SPEED = 60

/** The farthest left/top a buddy of `size` may stand at inside `area`, and where the area starts. Never below the start. */
export function bounds(a: Area) {
  const minX = a.left
  const minY = a.top
  return { minX, minY, maxX: Math.max(minX, a.width - a.right - a.size), maxY: Math.max(minY, a.height - a.bottom - a.size) }
}

/** Somewhere new to walk to: inside the area, and not right next to where the buddy is now (when the area is big enough).
 *  `rand` returns numbers in [0, 1), so a test can pass a fixed sequence. */
export function nextSpot(rand: () => number, a: Area, from: Spot, minMove = 140): Spot {
  const { minX, minY, maxX, maxY } = bounds(a)
  let spot: Spot = from
  for (let i = 0; i < 8; i++) {
    spot = { x: Math.round(minX + rand() * (maxX - minX)), y: Math.round(minY + rand() * (maxY - minY)) }
    if (Math.hypot(spot.x - from.x, spot.y - from.y) >= minMove) return spot
  }
  return spot
}

/** Seconds to walk between two spots at WALK_SPEED, so a long way takes longer and the pace looks even. */
export const walkSeconds = (from: Spot, to: Spot) => Math.max(0.6, Math.hypot(to.x - from.x, to.y - from.y) / WALK_SPEED)

export type PointerSample = Spot & { time: number }

const FLING_FRICTION = 1.2 // velocity decay per second
const BOUNCE_RETAINED = 0.8
export const DRAG_THRESHOLD = 5
export const DROP_HOLD_MS = 200
export const FLING_STOP_SPEED = 65

/** Motion sets the strength and direction of a throw. Holding the pointer still parks the buddy. */
export function flingVelocity(samples: PointerSample[], releasedAt: number): Spot | null {
  const last = samples.at(-1)
  const previous = samples.at(-2)
  if (!last || !previous || releasedAt - last.time >= DROP_HOLD_MS) return null

  const start = samples.findLast((sample) => last.time - sample.time <= 70 && Math.hypot(last.x - sample.x, last.y - sample.y) >= DRAG_THRESHOLD) ?? previous
  const dx = last.x - start.x
  const dy = last.y - start.y
  const distance = Math.hypot(dx, dy)
  if (!distance) return null

  const seconds = Math.max(16, last.time - start.time) / 1000
  const speed = Math.max(210, Math.min(2600, distance / seconds))
  return { x: dx * speed / distance, y: dy * speed / distance }
}

function bounceAxis(position: number, velocity: number, min: number, max: number, travel: number, drag: number) {
  if (min === max) return { position: min, velocity: 0 }
  let next = position + velocity * travel
  let speed = velocity * drag
  while (next < min || next > max) {
    const wall = next < min ? min : max
    next = wall + (wall - next) * BOUNCE_RETAINED
    speed *= -BOUNCE_RETAINED
  }
  return { position: next, velocity: speed }
}

/** Advance a fling while slowing it down and reflecting any overshoot at the workspace edges. */
export function bounceStep(position: Spot, velocity: Spot, limits: ReturnType<typeof bounds>, seconds: number) {
  const drag = Math.exp(-FLING_FRICTION * seconds)
  const travel = (1 - drag) / FLING_FRICTION
  const x = bounceAxis(position.x, velocity.x, limits.minX, limits.maxX, travel, drag)
  const y = bounceAxis(position.y, velocity.y, limits.minY, limits.maxY, travel, drag)
  return { position: { x: x.position, y: y.position }, velocity: { x: x.velocity, y: y.velocity } }
}

/** The points of the hedgehog's spiky back (a 48 point star), as an SVG `points` value. */
export function spikes(): string {
  const p: string[] = []
  for (let i = 0; i < 48; i++) {
    const a = (i * Math.PI) / 24
    const r = i % 2 ? 70 : 84
    p.push(`${(100 + r * Math.cos(a)).toFixed(1)},${(106 + r * Math.sin(a)).toFixed(1)}`)
  }
  return p.join(' ')
}

/** Phones and narrow windows: below this width (px) the buddy is off unless the learner turns it on, as there is little room. */
export const NARROW = 700

/** Whether the buddy walks. On a wide screen it follows the saved setting (on unless turned off); on a narrow one it is off until the
 *  learner turned it on on this device (`localOn`), whatever the account setting says. */
export const buddyWalks = (narrow: boolean, savedOn: boolean | undefined, localOn: boolean): boolean => (narrow ? localOn : savedOn !== false)

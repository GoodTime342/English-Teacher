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

export type Box = { left: number; top: number; right: number; bottom: number }

const CONTENT_OVERLAP = 5 // px of the buddy's box that may touch content: its drawing does not reach the edges
const GRID = 16 // px between the spots that are tried

/** Whether a buddy walking straight from one spot to another (or standing, when they are the same) would cover the box. */
function covers(from: Spot, to: Spot, size: number, box: Box) {
  let enter = 0
  let leave = 1
  for (const [start, end, min, max] of [
    [from.x, to.x, box.left - size + CONTENT_OVERLAP, box.right - CONTENT_OVERLAP],
    [from.y, to.y, box.top - size + CONTENT_OVERLAP, box.bottom - CONTENT_OVERLAP],
  ]) {
    if (start === end) {
      if (start <= min || start >= max) return false
      continue
    }
    const a = (min - start) / (end - start)
    const b = (max - start) / (end - start)
    enter = Math.max(enter, Math.min(a, b))
    leave = Math.min(leave, Math.max(a, b))
    if (enter >= leave) return false
  }
  return true
}

export const isClear = (from: Spot, to: Spot, size: number, content: Box[]) => !content.some((box) => covers(from, to, size, box))

/** The next place to walk to without covering any content on the way. A buddy that stands on content goes to the nearest empty place.
 *  Null when there is nowhere to go: it stays where it is. */
export function nextClearSpot(rand: () => number, a: Area, from: Spot, content: Box[], minMove = 140): Spot | null {
  const { minX, minY, maxX, maxY } = bounds(a)
  const free: Spot[] = []
  for (let y = minY; y <= maxY; y += GRID) {
    for (let x = minX; x <= maxX; x += GRID) if (isClear({ x, y }, { x, y }, a.size, content)) free.push({ x, y })
  }
  const distance = (spot: Spot) => Math.hypot(spot.x - from.x, spot.y - from.y)
  if (!isClear(from, from, a.size, content)) {
    return free.length ? free.reduce((best, spot) => (distance(spot) < distance(best) ? spot : best)) : null
  }
  const reachable = free.filter((spot) => distance(spot) >= GRID && isClear(from, spot, a.size, content))
  const far = reachable.filter((spot) => distance(spot) >= minMove)
  const choices = far.length ? far : reachable
  return choices.length ? choices[Math.floor(rand() * choices.length)] : null
}

/** Seconds to walk between two spots at WALK_SPEED, so a long way takes longer and the pace looks even. */
export const walkSeconds = (from: Spot, to: Spot) => Math.max(0.6, Math.hypot(to.x - from.x, to.y - from.y) / WALK_SPEED)

export type PointerSample = Spot & { time: number }

const FLING_FRICTION = 1.2 // velocity decay per second
const BOUNCE_RETAINED = 0.8
export const DRAG_THRESHOLD = 5
export const RELEASE_WINDOW_MS = 80 // the hand's speed at the release is measured over this last part of the drag
const MIN_WINDOW_MS = 16 // a drag shorter than this is too short to measure a speed on
const THROW_SPEED = 300 // px/s: a hand slower than this when it lets go is putting the buddy down
const MAX_THROW_SPEED = 2600
export const FLING_STOP_SPEED = 65

/** The throw is the hand's own speed and direction as it lets go: still moving throws the buddy, slowed down or stopped puts it down (null). */
export function flingVelocity(samples: PointerSample[], releasedAt: number): Spot | null {
  const last = samples.at(-1)
  if (!last || samples.length < 2) return null

  const from = Math.max(samples[0].time, releasedAt - RELEASE_WINDOW_MS)
  const next = samples.findIndex((sample) => sample.time > from)
  if (next < 1) return null // nothing moved inside the window
  // Where the hand was when the window opened, between the two points around that moment.
  const a = samples[next - 1]
  const b = samples[next]
  const part = (from - a.time) / (b.time - a.time)
  const dx = last.x - (a.x + (b.x - a.x) * part)
  const dy = last.y - (a.y + (b.y - a.y) * part)

  const seconds = Math.max(MIN_WINDOW_MS, releasedAt - from) / 1000
  const speed = Math.hypot(dx, dy) / seconds
  if (speed < THROW_SPEED) return null
  const scale = Math.min(1, MAX_THROW_SPEED / speed) / seconds
  return { x: dx * scale, y: dy * scale }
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

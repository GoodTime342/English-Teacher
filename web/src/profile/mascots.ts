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

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bounceStep, bounds, buddyWalks, FLING_STOP_SPEED, flingVelocity, FRAMES, isClear, isFrame, isMascot, MASCOTS, needsPremium, nextClearSpot, nextSpot, spikes, walkSeconds, WALK_SPEED, type Area } from './mascots.ts'

const area: Area = { width: 1000, height: 700, size: 64, top: 80, right: 100, bottom: 120, left: 240 }

test('only the known buddies and frames are accepted', () => {
  for (const m of MASCOTS) assert.ok(isMascot(m))
  for (const f of FRAMES) assert.ok(isFrame(f))
  for (const v of ['', 'dragon', 'PIP', null, undefined, 3]) assert.ok(!isMascot(v) && !isFrame(v), String(v))
})

test('the bounds keep the whole buddy inside the margins', () => {
  assert.deepEqual(bounds(area), { minX: 240, minY: 80, maxX: 836, maxY: 516 })
})

test('in a tiny area the buddy has one place to stand, not a negative range', () => {
  const tiny: Area = { ...area, width: 200, height: 150 }
  const b = bounds(tiny)
  assert.equal(b.maxX, b.minX)
  assert.equal(b.maxY, b.minY)
  assert.deepEqual(nextSpot(() => 0.5, tiny, { x: b.minX, y: b.minY }), { x: b.minX, y: b.minY })
})

test('every spot picked is inside the area, whatever the random numbers are', () => {
  const { minX, minY, maxX, maxY } = bounds(area)
  for (const r of [0, 0.0001, 0.5, 0.9999]) {
    const s = nextSpot(() => r, area, { x: 500, y: 300 })
    assert.ok(s.x >= minX && s.x <= maxX && s.y >= minY && s.y <= maxY, JSON.stringify(s))
  }
})

test('a new spot is a real walk away from the old one', () => {
  let n = 0
  const seq = [0.5, 0.5, 0.02, 0.97] // the first try lands on top of where it stands, the second is far away
  const from = { x: 538, y: 298 }
  const s = nextSpot(() => seq[n++ % seq.length], area, from)
  assert.ok(Math.hypot(s.x - from.x, s.y - from.y) >= 140, JSON.stringify(s))
})

const emptyArea: Area = { width: 600, height: 400, size: 72, top: 0, right: 0, bottom: 0, left: 0 }

test('a walk never covers content, on the way or at the end', () => {
  const content = [{ left: 200, top: 0, right: 300, bottom: 250 }, { left: 400, top: 200, right: 560, bottom: 230 }]
  let spot = { x: 0, y: 0 }
  for (let i = 0; i < 200; i++) {
    const to = nextClearSpot(Math.random, emptyArea, spot, content)
    assert.ok(to && isClear(spot, to, 72, content))
    assert.ok(to.x >= 0 && to.x <= 528 && to.y >= 0 && to.y <= 328)
    spot = to
  }
})

test('a straight way through content is not clear, even when both ends are', () => {
  const wall = [{ left: 200, top: 0, right: 300, bottom: 400 }]
  assert.ok(!isClear({ x: 0, y: 0 }, { x: 400, y: 0 }, 72, wall))
  assert.ok(isClear({ x: 0, y: 0 }, { x: 100, y: 300 }, 72, wall))
})

test('a buddy standing on content goes to the nearest empty place, and stays when there is none', () => {
  const content = [{ left: 0, top: 0, right: 600, bottom: 200 }]
  assert.deepEqual(nextClearSpot(Math.random, emptyArea, { x: 160, y: 100 }, content), { x: 160, y: 208 })
  assert.equal(nextClearSpot(Math.random, emptyArea, { x: 160, y: 100 }, [{ left: 0, top: 0, right: 600, bottom: 400 }]), null)
})

test('a longer walk takes longer, and a very short one is not instant', () => {
  const a = { x: 0, y: 0 }
  assert.equal(walkSeconds(a, { x: WALK_SPEED * 10, y: 0 }), 10)
  assert.ok(walkSeconds(a, { x: 600, y: 0 }) > walkSeconds(a, { x: 300, y: 0 }))
  assert.equal(walkSeconds(a, { x: 1, y: 0 }), 0.6)
})

/** A hand that moves `distance` px to the right in `duration` ms, speeding up and then slowing to a stop, read every `every` ms until `until`. */
const handMove = (distance: number, duration: number, until: number, every = 8) =>
  Array.from({ length: Math.floor(until / every) + 1 }, (_, i) => {
    const s = Math.min(1, (i * every) / duration)
    return { x: distance * (10 * s ** 3 - 15 * s ** 4 + 6 * s ** 5), y: 0, time: i * every }
  })

test('a throw takes the speed and direction of the hand at the release, up to a cap', () => {
  const start = { x: 0, y: 0, time: 0 }
  assert.deepEqual(flingVelocity([start, { x: 30, y: 40, time: 50 }], 50), { x: 600, y: 800 })
  assert.equal(flingVelocity([start, { x: 500, y: 0, time: 50 }], 50)?.x, 2600)
  assert.equal(flingVelocity([start], 50), null)
})

test('only the end of the drag counts: pulling back first does not change the direction', () => {
  const samples = [{ x: 0, y: 0, time: 0 }, { x: -200, y: 0, time: 100 }, { x: -120, y: 0, time: 180 }]
  assert.deepEqual(flingVelocity(samples, 180), { x: 1000, y: 0 })
})

test('letting go while the hand still moves throws, at any mouse polling rate', () => {
  for (const every of [1, 8, 16]) {
    assert.ok(flingVelocity(handMove(300, 250, 125, every), 125)!.x > 1200)
    assert.ok(flingVelocity(handMove(300, 250, 175, every), 175)!.x > 1200)
    assert.ok(flingVelocity(handMove(250, 400, 240, every), 240)!.x > 800)
  }
})

test('dragging the buddy somewhere and letting go leaves it there', () => {
  for (const every of [1, 8, 16]) {
    assert.equal(flingVelocity(handMove(400, 600, 600, every), 640), null)
    assert.equal(flingVelocity(handMove(350, 350, 350, every), 410), null)
    assert.equal(flingVelocity(handMove(350, 350, 350, every), 1000), null)
    assert.equal(flingVelocity(handMove(200, 2000, 1000, every), 1000), null) // slow all the way, still moving
  }
})

test('a strong fling rebounds on both axes, loses speed, and settles inside the workspace', () => {
  const limits = { minX: 0, maxX: 900, minY: 0, maxY: 600 }
  let position = { x: 760, y: 500 }
  let velocity = { x: 2200, y: 1250 }
  let rebounds = 0
  for (let frame = 0; frame < 240; frame++) {
    const next = bounceStep(position, velocity, limits, 1 / 60)
    if (next.velocity.x * velocity.x < 0) rebounds++
    if (next.velocity.y * velocity.y < 0) rebounds++
    assert.ok(next.position.x >= 0 && next.position.x <= limits.maxX)
    assert.ok(next.position.y >= 0 && next.position.y <= limits.maxY)
    assert.ok(Math.hypot(next.velocity.x, next.velocity.y) <= Math.hypot(velocity.x, velocity.y))
    position = next.position
    velocity = next.velocity
  }
  assert.ok(rebounds >= 3)
  assert.ok(Math.hypot(velocity.x, velocity.y) < FLING_STOP_SPEED)
})

test('a fling with a collapsed travel axis stays fixed along that axis', () => {
  const limits = { minX: 10, maxX: 10, minY: 0, maxY: 600 }
  const next = bounceStep({ x: 10, y: 450 }, { x: 1550, y: -300 }, limits, 1 / 60)
  assert.equal(next.position.x, 10)
  assert.equal(next.velocity.x, 0)
  assert.ok(next.position.y < 450)
})

test('the hedgehog back has 48 points', () => {
  assert.equal(spikes().split(' ').length, 48)
})

test('the buddy walks by the account setting on a wide screen, and only when turned on for the device on a narrow one', () => {
  assert.equal(buddyWalks(false, true, false), true)
  assert.equal(buddyWalks(false, undefined, false), true) // on unless turned off
  assert.equal(buddyWalks(false, false, true), false)
  assert.equal(buddyWalks(true, true, false), false) // phones: off by default, whatever the account says
  assert.equal(buddyWalks(true, false, true), true) // until turned on for this device
})

test('four buddies and the gold frame are Premium; pip and the other frames are free', () => {
  assert.deepEqual(MASCOTS.filter((m) => needsPremium('mascot', m)), ['olu', 'fenn', 'tilly', 'hedgy'])
  assert.deepEqual(FRAMES.filter((f) => needsPremium('frame', f)), ['gold'])
  assert.equal(needsPremium('mascot', ''), false)
})

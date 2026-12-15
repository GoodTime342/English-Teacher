import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bounceStep, bounds, buddyWalks, FLING_STOP_SPEED, flingVelocity, FRAMES, isFrame, isMascot, MASCOTS, needsPremium, nextSpot, spikes, walkSeconds, WALK_SPEED, type Area } from './mascots.ts'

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

test('a longer walk takes longer, and a very short one is not instant', () => {
  const a = { x: 0, y: 0 }
  assert.equal(walkSeconds(a, { x: WALK_SPEED * 10, y: 0 }), 10)
  assert.ok(walkSeconds(a, { x: 600, y: 0 }) > walkSeconds(a, { x: 300, y: 0 }))
  assert.equal(walkSeconds(a, { x: 1, y: 0 }), 0.6)
})

test('releasing in motion always throws, with a visible minimum and a cap on speed', () => {
  const start = { x: 0, y: 0, time: 0 }
  const fast = { x: 30, y: 40, time: 50 }
  assert.deepEqual(flingVelocity([start, fast], 50), { x: 600, y: 800 })
  assert.equal(flingVelocity([start, { x: 8, y: 0, time: 50 }], 50)?.x, 210)
  assert.equal(flingVelocity([start, { x: 8, y: 0, time: 250 }], 260)?.x, 210)
  assert.equal(flingVelocity([start, { x: 500, y: 0, time: 50 }], 50)?.x, 2600)
})

test('the last quick movement can throw the buddy back in the opposite direction', () => {
  const samples = [{ x: 0, y: 0, time: 0 }, { x: 40, y: 0, time: 45 }, { x: 75, y: 0, time: 85 }, { x: 40, y: 0, time: 105 }]
  assert.deepEqual(flingVelocity(samples, 106), { x: -1750, y: 0 })
})

test('holding the drop point still parks the buddy', () => {
  const samples = [{ x: 0, y: 0, time: 0 }, { x: 60, y: 0, time: 250 }]
  assert.equal(flingVelocity(samples, 449)?.x, 240)
  assert.equal(flingVelocity(samples, 450), null)
  assert.equal(flingVelocity(samples.slice(0, 1), 50), null)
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

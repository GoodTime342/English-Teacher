/// <reference types="node" />
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { placeCard } from './tourPlace.ts'

const card = { width: 320, height: 200 }

test('beside an entry of the side menu, the card goes to its right', () => {
  const p = placeCard({ left: 12, top: 300, width: 184, height: 36 }, card, { width: 1280, height: 800 })
  assert.equal(p.left, 12 + 184 + 14)
  assert.equal(p.top, 300 + 18 - 100)
})

test('on a phone, an entry of the bottom tab bar gets the card above it, inside the window', () => {
  const p = placeCard({ left: 80, top: 760, width: 70, height: 56 }, card, { width: 390, height: 844 })
  assert.ok(p.top + card.height <= 760)
  assert.ok(p.left >= 12 && p.left + card.width <= 390 - 12)
})

test('the chat button in the bottom right corner gets the card on its left', () => {
  const p = placeCard({ left: 1216, top: 700, width: 44, height: 44 }, card, { width: 1280, height: 800 })
  assert.equal(p.left, 1216 - 14 - 320)
  assert.ok(p.top + card.height <= 800 - 12)
})

test('a wide target near the top (the page tabs) gets the card below it', () => {
  const p = placeCard({ left: 240, top: 90, width: 900, height: 40 }, card, { width: 1280, height: 800 })
  assert.equal(p.top, 90 + 40 + 14)
})

test('with nothing to point at the card is in the middle', () => {
  assert.deepEqual(placeCard(null, card, { width: 1000, height: 800 }), { left: 340, top: 300 })
})

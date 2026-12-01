import test from 'node:test'
import assert from 'node:assert/strict'
import { byLevel, DEFAULT_PREFS, prefsOf, sessionQueue } from './reviewQueue.ts'
import type { VocabWord } from '../types.ts'

const w = (id: number, srs_level = 0) => ({ id, srs_level }) as VocabWord

test('a session takes the learned words first and at most the limit of each kind', () => {
  const due = [w(1, 0), w(2, 3), w(3, 0), w(4, 2), w(5, 4), w(6, 0)]
  assert.deepEqual(sessionQueue(due, { newLimit: 2, limit: 2, random: false }), [2, 4, 1, 3])
  assert.deepEqual(sessionQueue(due, { newLimit: 0, limit: 10, random: false }), [2, 4, 5])
  assert.deepEqual(sessionQueue(due, { newLimit: 10, limit: 10, random: false }), [2, 4, 5, 1, 3, 6])
  assert.deepEqual(sessionQueue([], { newLimit: 5, limit: 5, random: true }), [])
})

test('random picks the new words by chance and leaves the learned ones in their order', () => {
  const due = [w(1, 2), w(2, 0), w(3, 0), w(4, 0), w(5, 3)]
  const seen = new Set<string>()
  for (let i = 0; i < 40; i++) seen.add(sessionQueue(due, { newLimit: 2, limit: 9, random: true }, Math.random).join())
  assert.ok(seen.size > 1, 'the same picks every time')
  for (const k of seen) assert.ok(k.startsWith('1,5,'), k)
  assert.deepEqual(sessionQueue(due, { newLimit: 3, limit: 9, random: true }, () => 0).slice(0, 2), [1, 5])
  assert.equal(new Set(sessionQueue(due, { newLimit: 3, limit: 9, random: true })).size, 5)
})

test('the preferences come from the settings, a missing or wrong one is the default', () => {
  assert.deepEqual(prefsOf({}), DEFAULT_PREFS)
  assert.deepEqual(prefsOf({ rev_limit: 'x', rev_random: 1, rev_new_limit: 7, rev_show_image: false }), { ...DEFAULT_PREFS, newLimit: 7, showImage: false })
})

test('words are counted at each memory level, a level beyond 6 counting as 6', () => {
  assert.deepEqual(byLevel([w(1, 0), w(2, 0), w(3, 1), w(4, 6), w(5, 9), { id: 6 } as VocabWord]), [3, 1, 0, 0, 0, 0, 2])
})

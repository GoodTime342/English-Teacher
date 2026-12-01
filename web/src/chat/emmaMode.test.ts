import test from 'node:test'
import assert from 'node:assert/strict'
import { EMMA_MODES, emmaMode, newTargetHits, talkMs } from './emmaMode.ts'

test('a reaction comes first, then talking, thinking, listening and rest', () => {
  assert.equal(emmaMode({}), 'idle')
  assert.equal(emmaMode({ listening: true }), 'listening')
  assert.equal(emmaMode({ listening: true, thinking: true }), 'thinking')
  assert.equal(emmaMode({ thinking: true, talking: true }), 'talking')
  assert.equal(emmaMode({ talking: true, flash: 'happy' }), 'happy')
  assert.equal(emmaMode({ talking: true, thinking: true, listening: true, flash: 'correcting' }), 'correcting')
  assert.equal(emmaMode({ flash: null, listening: true }), 'listening')
})

test('only a happy or correcting flash counts as a reaction', () => {
  assert.equal(emmaMode({ flash: 'talking' }), 'idle')
  assert.equal(emmaMode({ flash: 'idle', listening: true }), 'listening')
})

test('she has the six modes of the design', () => {
  assert.deepEqual([...EMMA_MODES], ['idle', 'listening', 'thinking', 'talking', 'happy', 'correcting'])
})

test('target words are found once, in any case', () => {
  const targets = ['would like', 'to go', 'refill', 'receipt']
  assert.deepEqual(newTargetHits(targets, 'I would like a latte TO GO please', []), ['would like', 'to go'])
  assert.deepEqual(newTargetHits(targets, 'I would like a latte to go', ['would like']), ['to go'])
  assert.deepEqual(newTargetHits(targets, 'hello', []), [])
})

test('how long a reply is talked is bounded', () => {
  assert.equal(talkMs('Hi'), 1200)
  assert.equal(talkMs('x'.repeat(100)), 3500)
  assert.equal(talkMs('x'.repeat(1000)), 6000)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { markAskGoal, takeAskGoal } from './askGoal.ts'

function fakeStorage() {
  const m = new Map<string, string>()
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } })
}

test('the goal is asked once after an account is made, and only when there is none', () => {
  fakeStorage()
  assert.equal(takeAskGoal(), false)
  markAskGoal('Work and career') // already has a goal: nothing to ask
  assert.equal(takeAskGoal(), false)
  markAskGoal('')
  assert.equal(takeAskGoal(), true)
  assert.equal(takeAskGoal(), false) // once
})

test('blocked storage means no question, not a crash', () => {
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, get: () => { throw new Error('blocked') } })
  assert.doesNotThrow(() => markAskGoal(''))
  assert.equal(takeAskGoal(), false)
})

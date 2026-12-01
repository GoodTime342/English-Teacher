import test from 'node:test'
import assert from 'node:assert/strict'
import { allTicked, toggle, toggleShown } from './wordSelect.ts'

test('a word is ticked, then unticked, and the set it came from is not changed', () => {
  const none = new Set<number>()
  const one = toggle(none, 5)
  assert.deepEqual([...one], [5])
  assert.deepEqual([...none], [])
  assert.deepEqual([...toggle(one, 5)], [])
})

test('"all shown" ticks everything shown, and unticks it when it was all ticked', () => {
  const shown = [1, 2, 3]
  assert.equal(allTicked(shown, new Set([1, 2])), false)
  assert.equal(allTicked([], new Set([1])), false)
  assert.deepEqual([...toggleShown(shown, new Set([2]))].sort(), [1, 2, 3])
  assert.deepEqual([...toggleShown(shown, new Set([1, 2, 3]))], [])
})

test('words ticked but no longer shown keep their tick when "all shown" is used', () => {
  assert.deepEqual([...toggleShown([1, 2], new Set([9]))].sort(), [1, 2, 9])
  assert.deepEqual([...toggleShown([1, 2], new Set([1, 2, 9]))], [9])
})

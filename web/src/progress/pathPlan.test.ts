import test from 'node:test'
import assert from 'node:assert/strict'
import { MINUTE_CHOICES, offlinePath, targetsAbove, weeksFor } from './pathPlan.ts'
import type { Scenario } from '../types.ts'

const sc = (id: string, level: Scenario['level'], minutes = 8): Scenario => ({ id, title: id, level, minutes, description: '', goal: '', opener: '', targets: [] })
const SCEN = [sc('a', 'B1'), sc('b', 'B1'), sc('c', 'B2'), sc('d', 'C1')]

test('only levels above the current one can be aimed for', () => {
  assert.deepEqual(targetsAbove('B1'), ['B2', 'C1', 'C2'])
  assert.deepEqual(targetsAbove('C2'), [])
})

test('weeks: one row per level up to the target, fewer weeks with more minutes, never zero', () => {
  const slow = weeksFor('B1', 0, 'C1', 10)
  assert.deepEqual(slow.map((r) => r.level), ['B1', 'B2'])
  const fast = weeksFor('B1', 0, 'C1', 60)
  assert.ok(fast[0].weeks < slow[0].weeks && fast.every((r) => r.weeks >= 1))
  assert.ok(weeksFor('B1', 90, 'B2', 10)[0].weeks <= weeksFor('B1', 0, 'B2', 10)[0].weeks) // progress already made counts
  assert.deepEqual(weeksFor('B1', 0, 'B1', 20), [])
})

test('the offline plan has stages with scenarios, the minutes given and today\'s tasks', () => {
  const p = offlinePath('B1', 40, 'C1', 20, SCEN, new Set(['a']), 3)
  assert.deepEqual(p.stages.map((s) => [s.level, s.state, s.percent]), [['B1', 'current', 40], ['B2', 'upcoming', 0]])
  assert.deepEqual(p.stages[0].scenarios.map((s) => [s.id, s.done]), [['a', true], ['b', false]])
  assert.equal(p.weeks, p.stages.reduce((n, s) => n + s.weeks, 0))
  const speak = p.today.find((t) => t.kind === 'speak')
  assert.ok(speak && speak.kind === 'speak' && speak.scenario_id === 'b') // the next one not done
  assert.equal(p.today[0].kind, 'review') // words are due
  assert.equal(p.reached, false)
})

test('a short day keeps the first two tasks only', () => {
  const p = offlinePath('B1', 0, 'C1', 5, SCEN, new Set(), 0)
  assert.deepEqual(p.today.map((t) => t.kind), ['speak', 'pronounce'])
  assert.ok(MINUTE_CHOICES.includes(10))
})

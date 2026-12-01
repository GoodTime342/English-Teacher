import test from 'node:test'
import assert from 'node:assert/strict'
import { familyOf, groupPacks, lookOf } from './packGroups.ts'
import type { PackSummary } from '../types.ts'

const p = (set: string, part: number, parts: number, total: number, added = 0, known = 0): PackSummary => ({ id: `${set}-${part}`, set, part, parts, title: set, title_vi: set, description: '', description_vi: '', source: '', license: '', url: '', total, added, known, left: total - added - known })

test('a set belongs to the family its id starts with', () => {
  assert.equal(familyOf('toeic-500'), 'toeic')
  assert.equal(familyOf('cefr-a1'), 'cefr')
  assert.equal(familyOf('general'), 'general')
})

test('packages are grouped into sets and sets into families, in the order they come, with the counts', () => {
  const g = groupPacks([p('toeic-500', 1, 2, 60, 10, 5), p('toeic-500', 2, 2, 40), p('toeic-more', 1, 1, 50, 0, 20), p('business-1', 1, 1, 30), p('cefr-a1', 1, 1, 60, 6)])
  assert.deepEqual(g.map((f) => [f.family, f.sets.map((s) => s.set), f.total, f.done]), [['toeic', ['toeic-500', 'toeic-more'], 150, 35], ['business', ['business-1'], 30, 0], ['cefr', ['cefr-a1'], 60, 6]])
  assert.deepEqual(g[0].sets[0].items.map((x) => x.part), [1, 2])
  assert.equal(g[0].sets[0].done, 15)
  assert.deepEqual(groupPacks([]), [])
})

test('every family has an icon and a colour, and an unknown one gets a default', () => {
  for (const f of ['toeic', 'business', 'general', 'cefr']) assert.ok(lookOf(f).icon.startsWith('ph-') && lookOf(f).color)
  assert.ok(lookOf('mystery').icon)
})

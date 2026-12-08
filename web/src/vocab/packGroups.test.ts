import test from 'node:test'
import assert from 'node:assert/strict'
import { familyOf, groupPacks, isTopic, topicCards, lookOf, lookOfPack, suggestedPacks, topicColor, topicOf } from './packGroups.ts'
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

test('a themed set: its topic, its own look, and the easiest set of each topic suggested', () => {
  assert.equal(topicOf('topic-eating-out-b2'), 'eating-out')
  assert.equal(topicOf('topic-food-a'), 'food')
  assert.equal(isTopic('topic-food-a'), true)
  assert.equal(isTopic('toeic-500'), false)
  assert.equal(topicColor('food'), topicColor('food'))
  assert.deepEqual(lookOfPack({ set: 'topic-food-b', icon: 'cooking-pot' }), { icon: 'ph-cooking-pot', color: topicColor('food') })
  assert.equal(lookOfPack({ set: 'toeic-500', icon: null }).icon, 'ph-certificate')
  const pk = (set: string, added = 0, left = 20): PackSummary => ({ ...p(set, 1, 1, 20, added), left })
  const list = [pk('toeic-500'), pk('topic-food-a'), pk('topic-food-b'), pk('topic-travel-a1'), pk('topic-travel-a2'), pk('topic-home-a', 3)]
  assert.deepEqual(suggestedPacks(list).map((p) => p.set), ['topic-home-a', 'topic-food-a', 'topic-travel-a1'])
  assert.deepEqual(suggestedPacks([pk('toeic-500')]).map((p) => p.set), ['toeic-500'])
})

test('the topic shelf shows one card per topic: the next set not finished', () => {
  const pk = (set: string, band: string, left = 20): PackSummary => ({ ...p(set, 1, 1, 20), band, left })
  const list = [pk('topic-food-a1', 'A1-A2', 0), pk('topic-food-a2', 'A1-A2'), pk('topic-food-b', 'B1-B2'), pk('topic-home-a', 'A1-A2', 0), pk('toeic-500', '')]
  assert.deepEqual(topicCards(list, null).map((c) => [c.pack.set, c.k, c.n]), [['topic-food-a2', 2, 3], ['topic-home-a', 1, 1]])
  assert.deepEqual(topicCards(list, 'B1-B2').map((c) => [c.pack.set, c.k, c.n]), [['topic-food-b', 1, 1]])
})

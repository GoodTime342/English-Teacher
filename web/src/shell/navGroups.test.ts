import test from 'node:test'
import assert from 'node:assert/strict'
import { GROUPS, SCREENS, groupOf, tabsFor } from './navGroups.ts'

test('six menu entries and one more for admins, and every page belongs to exactly one of them', () => {
  assert.equal(GROUPS.length, 7)
  assert.equal(GROUPS[GROUPS.length - 1].id, 'admin') // App.tsx shows it only to an admin
  for (const s of SCREENS) assert.equal(GROUPS.filter((g) => (g.pages as string[]).includes(s)).length, 1, s)
})

test('a tab is a page of its own entry', () => {
  for (const g of GROUPS) for (const t of g.tabs) assert.ok((g.pages as string[]).includes(t.page), `${g.id}: ${t.page}`)
})

test('the home entry holds today, the path and progress; speaking holds scenarios and pronunciation', () => {
  assert.equal(groupOf('path')?.id, 'home')
  assert.equal(groupOf('progress')?.id, 'home')
  assert.equal(groupOf('pron')?.id, 'speak')
  assert.equal(groupOf('chat')?.id, 'speak') // the entry stays lit during a conversation
  assert.equal(groupOf('onboard'), undefined)
})

test('tabs show on the pages that are tabs, not in a conversation or its summary, and not for single-page entries', () => {
  assert.deepEqual(tabsFor('home').map((t) => t.page), ['home', 'path', 'progress'])
  assert.deepEqual(tabsFor('pron').map((t) => t.page), ['scen', 'pron', 'shadow'])
  assert.deepEqual(tabsFor('chat'), [])
  assert.deepEqual(tabsFor('summary'), [])
  assert.deepEqual(tabsFor('vocab').map((t) => t.page), ['vocab', 'vtest'])
  assert.equal(groupOf('vtest')?.id, 'vocab')
  assert.deepEqual(tabsFor('settings'), [])
  assert.equal(groupOf('billing')?.id, 'settings') // reached from the crown beside the profile, but it still lights Settings
  assert.deepEqual(tabsFor('friends').map((t) => t.page), ['arena', 'board', 'friends'])
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { parsePath, pathFor, type Page } from './route.ts'

test('every page that can be opened from an address round-trips', () => {
  for (const p of ['home', 'path', 'scen', 'vocab', 'vtest', 'pron', 'shadow', 'news', 'progress', 'settings'] as Page[]) assert.deepEqual(parsePath(pathFor(p)), { page: p, article: null }, p)
})

test('a news article has its own address', () => {
  assert.equal(pathFor('news', 42), '/news/42')
  assert.equal(pathFor('news'), '/news')
  assert.equal(pathFor('vocab', 42), '/vocabulary') // an article only means something on the news page
  assert.deepEqual(parsePath('/news/42'), { page: 'news', article: 42 })
  assert.deepEqual(parsePath('/news/42/'), { page: 'news', article: 42 })
})

test('a conversation and its summary open the scenario list again; anything unknown goes home', () => {
  assert.equal(pathFor('chat'), '/scenarios/talk')
  assert.deepEqual(parsePath('/scenarios/talk'), { page: 'scen', article: null })
  assert.deepEqual(parsePath('/scenarios/summary'), { page: 'scen', article: null })
  for (const p of ['/', '', '/nope', '/news/abc', '/news/1/2', '/api/health']) assert.deepEqual(parsePath(p), { page: 'home', article: null }, p)
})

test('trailing slashes do not matter', () => {
  assert.equal(parsePath('/vocabulary/').page, 'vocab')
  assert.equal(parsePath('/vocabulary/test///').page, 'vtest')
})

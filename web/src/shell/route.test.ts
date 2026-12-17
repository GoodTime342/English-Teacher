import test from 'node:test'
import assert from 'node:assert/strict'
import { authDialogOf, emailLinkOf, parsePath, pathFor, type Page } from './route.ts'

test('every page that can be opened from an address round-trips', () => {
  for (const p of ['landing', 'home', 'path', 'scen', 'vocab', 'vtest', 'pron', 'shadow', 'news', 'progress', 'arena', 'board', 'friends', 'settings', 'billing'] as Page[]) assert.deepEqual(parsePath(pathFor(p)), { page: p, article: null, sub: null }, p)
})

test('a news article has its own address', () => {
  assert.equal(pathFor('news', 42), '/news/42')
  assert.equal(pathFor('news'), '/news')
  assert.equal(pathFor('vocab', 42), '/vocabulary') // an article only means something on the news page
  assert.deepEqual(parsePath('/news/42'), { page: 'news', article: 42, sub: null })
  assert.deepEqual(parsePath('/news/42/'), { page: 'news', article: 42, sub: null })
})

test('a conversation and its summary open the scenario list again; anything unknown goes to the home page', () => {
  assert.equal(pathFor('chat'), '/scenarios/talk')
  assert.deepEqual(parsePath('/scenarios/talk'), { page: 'scen', article: null, sub: null })
  assert.deepEqual(parsePath('/scenarios/summary'), { page: 'scen', article: null, sub: null })
  for (const p of ['/nope', '/news/abc', '/news/1/2', '/api/health']) assert.deepEqual(parsePath(p), { page: 'home', article: null, sub: null }, p)
})

test('trailing slashes do not matter', () => {
  assert.equal(parsePath('/vocabulary/').page, 'vocab')
  assert.equal(parsePath('/vocabulary/test///').page, 'vtest')
})

test('the parts of a page that have an address of their own', () => {
  assert.equal(pathFor('vocab', null, 'words'), '/vocabulary/words')
  assert.equal(pathFor('vocab', null, 'sets/toeic-1'), '/vocabulary/sets/toeic-1')
  assert.equal(pathFor('pron', null, 'sounds'), '/pronunciation/sounds')
  assert.equal(pathFor('shadow', null, 'levels'), '/shadowing/levels')
  assert.equal(pathFor('admin', null, 'users'), '/admin/users')
  assert.equal(pathFor('admin', null, 'log'), '/admin/log')
  assert.equal(pathFor('arena', null, 'duel/12'), '/arena/duel/12')
  assert.deepEqual(parsePath('/arena/duel/12'), { page: 'arena', article: null, sub: 'duel/12' })
  assert.deepEqual(parsePath('/friends/add/K7Q2MX'), { page: 'friends', article: null, sub: 'add/K7Q2MX' })
  assert.deepEqual(parsePath('/arena/duel/x'), { page: 'home', article: null, sub: null })
  assert.deepEqual(parsePath('/vocabulary/review'), { page: 'vocab', article: null, sub: 'review' })
  assert.deepEqual(parsePath('/vocabulary/sets/demo-1/'), { page: 'vocab', article: null, sub: 'sets/demo-1' })
  assert.deepEqual(parsePath('/admin/overview'), { page: 'admin', article: null, sub: 'overview' })
  // /env is the short address of the API keys tab; the page itself is still /admin/keys (and the app only shows it to admins)
  assert.deepEqual(parsePath('/env'), { page: 'admin', article: null, sub: 'keys' })
  assert.deepEqual(parsePath('/env/'), { page: 'admin', article: null, sub: 'keys' })
  assert.deepEqual(parsePath('/admin/keys'), { page: 'admin', article: null, sub: 'keys' })
  assert.equal(pathFor('admin', null, 'keys'), '/admin/keys')
  assert.deepEqual(parsePath('/admin/orders'), { page: 'admin', article: null, sub: 'orders' })
  assert.deepEqual(parsePath('/admin/scenarios'), { page: 'admin', article: null, sub: 'scenarios' })
  assert.deepEqual(parsePath('/admin/words'), { page: 'admin', article: null, sub: 'words' })
  assert.deepEqual(parsePath('/admin/questions'), { page: 'admin', article: null, sub: 'questions' })
  assert.deepEqual(parsePath('/admin/teachers'), { page: 'admin', article: null, sub: 'teachers' })
  assert.deepEqual(parsePath('/admin/news'), { page: 'admin', article: null, sub: 'news' })
  assert.deepEqual(parsePath('/admin/voices'), { page: 'admin', article: null, sub: 'voices' })
  // /vocabulary/test is the vocabulary size test, not a part of the vocabulary page
  assert.deepEqual(parsePath('/vocabulary/test'), { page: 'vtest', article: null, sub: null })
})

test('a part that is not an address is not used: the page opens on its first part', () => {
  assert.equal(pathFor('vocab', null, 'nope'), '/vocabulary')
  assert.equal(pathFor('vocab', null, 'sets/bad id!'), '/vocabulary')
  assert.equal(pathFor('home', null, 'words'), '/home')
  assert.equal(pathFor('admin', null, 'feedback'), '/admin') // the first tab is the page itself
  assert.deepEqual(parsePath('/vocabulary/nope'), { page: 'home', article: null, sub: null })
  assert.deepEqual(parsePath('/pronunciation/words'), { page: 'home', article: null, sub: null })
  assert.deepEqual(parsePath('/vocabulary/sets/a/b'), { page: 'home', article: null, sub: null })
})

test('the sign-in pop-up has addresses of its own', () => {
  assert.equal(authDialogOf('/login'), 'login')
  assert.equal(authDialogOf('/signup/'), 'signup')
  for (const p of ['/', '', '/vocabulary', '/login/x', '/loginx']) assert.equal(authDialogOf(p), null, p)
  assert.deepEqual(parsePath('/login'), { page: 'home', article: null, sub: null }) // a signed-in learner who opens it goes home
})

test('the root address is the landing page and the home page is /home', () => {
  assert.equal(pathFor('landing'), '/')
  assert.equal(pathFor('home'), '/home')
  assert.equal(pathFor('onboard'), '/home')
  for (const p of ['/', '', '//']) assert.deepEqual(parsePath(p), { page: 'landing', article: null, sub: null }, p)
  assert.deepEqual(parsePath('/home'), { page: 'home', article: null, sub: null })
  assert.deepEqual(parsePath('/home/'), { page: 'home', article: null, sub: null })
})

test('the links in emails carry a token', () => {
  assert.deepEqual(emailLinkOf('/verify', '?token=abcDEF_123-xyz'), { kind: 'verify', token: 'abcDEF_123-xyz' })
  assert.deepEqual(emailLinkOf('/reset/', '?token=abcDEF_123-xyz&x=1'), { kind: 'reset', token: 'abcDEF_123-xyz' })
  for (const [p, q] of [['/verify', ''], ['/verify', '?token=short'], ['/verify', '?token=has space in it!'], ['/reset', '?t=abcDEF_123-xyz'], ['/home', '?token=abcDEF_123-xyz'], ['/verify/x', '?token=abcDEF_123-xyz']]) assert.equal(emailLinkOf(p, q), null, p + q)
})

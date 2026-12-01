import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { buildNotices, localDay, markRead, readIds, unread } from './notifications.ts'
import type { VocabProgress } from '../types.ts'

const progress = (over: Partial<VocabProgress> = {}): VocabProgress => ({ goal: 5, today: 0, done: false, streak: 0, longest: 0, at_risk: false, week: [], ...over })
const texts = (n: ReturnType<typeof buildNotices>) => n.map((x) => x.text)

test('a new learner with nothing done is told the goal, the words and the buddy', () => {
  const n = buildNotices({ progress: progress(), due: 7, hasMascot: false, day: '2026-10-26' })
  assert.deepEqual(texts(n), ['notif.goalTodo', 'notif.due', 'notif.buddy'])
  assert.equal(n[0].n, 5)
  assert.equal(n[1].n, 7)
  assert.deepEqual(n.map((x) => x.to), ['vocab', 'vocab', 'settings'])
})

test('the goal counts down as words are reviewed, and reaching it is celebrated', () => {
  assert.equal(buildNotices({ progress: progress({ today: 3 }), due: 0, hasMascot: true, day: 'd' })[0].n, 2)
  assert.deepEqual(texts(buildNotices({ progress: progress({ today: 5, done: true }), due: 0, hasMascot: true, day: 'd' })), ['notif.goalDone'])
})

test('a streak in danger comes first; a kept streak is cheered once the goal is done', () => {
  const risk = buildNotices({ progress: progress({ streak: 4, at_risk: true }), due: 2, hasMascot: true, day: 'd' })
  assert.deepEqual(texts(risk), ['notif.streakRisk', 'notif.goalTodo', 'notif.due'])
  assert.equal(risk[0].n, 4)
  const kept = buildNotices({ progress: progress({ streak: 4, today: 5, done: true }), due: 0, hasMascot: true, day: 'd' })
  assert.deepEqual(texts(kept), ['notif.goalDone', 'notif.streak'])
})

test('no streak, no streak message; no words due, no due message; a buddy already picked, no nudge', () => {
  const n = buildNotices({ progress: progress({ today: 5, done: true }), due: 0, hasMascot: true, day: 'd' })
  assert.deepEqual(texts(n), ['notif.goalDone'])
})

test('before the progress has loaded only what is already known is shown', () => {
  assert.deepEqual(texts(buildNotices({ progress: null, due: 3, hasMascot: false, day: 'd' })), ['notif.due', 'notif.buddy'])
  assert.deepEqual(buildNotices({ progress: null, due: 0, hasMascot: true, day: 'd' }), [])
})

test('the daily ones carry the day in their id so they come back tomorrow; the buddy one does not', () => {
  const a = buildNotices({ progress: progress(), due: 1, hasMascot: false, day: '2026-10-26' })
  const b = buildNotices({ progress: progress(), due: 1, hasMascot: false, day: '2026-10-27' })
  assert.notDeepEqual(a.map((x) => x.id).slice(0, 2), b.map((x) => x.id).slice(0, 2))
  assert.equal(a.at(-1)!.id, 'buddy')
  assert.equal(b.at(-1)!.id, 'buddy')
  assert.equal(new Set(a.map((x) => x.id)).size, a.length)
})

test('the picture progress of the words added lately comes first, and moves on as pictures arrive', () => {
  const pics = (have: number) => ({ days: 3, recent: 10, recent_with_picture: have, total: 30, with_picture: have, words: [] })
  const a = buildNotices({ progress: progress(), due: 1, hasMascot: true, day: 'd', pictures: pics(6) })
  assert.deepEqual(texts(a).slice(0, 2), ['notif.pictures', 'notif.goalTodo'])
  assert.deepEqual([a[0].n, a[0].of, a[0].to], [6, 10, 'vocab'])
  const b = buildNotices({ progress: progress(), due: 1, hasMascot: true, day: 'd', pictures: pics(7) })
  assert.notEqual(a[0].id, b[0].id) // new numbers, unread again
  assert.equal(buildNotices({ progress: null, due: 0, hasMascot: true, day: 'd', pictures: pics(10) })[0].text, 'notif.picturesDone')
  assert.deepEqual(buildNotices({ progress: null, due: 0, hasMascot: true, day: 'd', pictures: { ...pics(0), recent: 0 } }), []) // nothing added lately
})

test('localDay is the local date, zero padded', () => {
  assert.equal(localDay(new Date(2026, 0, 5, 23, 59)), '2026-01-05')
  assert.equal(localDay(new Date(2026, 11, 31, 0, 0)), '2026-12-31')
})

// a small stand-in for the browser's storage
let store: Record<string, string> = {}
beforeEach(() => {
  store = {}
  ;(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => (store[k] = v), removeItem: (k: string) => delete store[k] }
})

test('what has been read is remembered, and only what is new counts as unread', () => {
  const n = buildNotices({ progress: progress(), due: 2, hasMascot: false, day: 'd' })
  assert.equal(unread(n, readIds()).length, 3)
  markRead(n.map((x) => x.id))
  assert.equal(unread(n, readIds()).length, 0)
  const later = buildNotices({ progress: progress({ today: 1 }), due: 2, hasMascot: false, day: 'd' }) // same day, same ids
  assert.equal(unread(later, readIds()).length, 0)
  const tomorrow = buildNotices({ progress: progress(), due: 2, hasMascot: false, day: 'e' })
  assert.deepEqual(unread(tomorrow, readIds()).map((x) => x.text), ['notif.goalTodo', 'notif.due']) // the buddy one stays read
})

test('only the newest read ids are kept', () => {
  const many = Array.from({ length: 100 }, (_, i) => `id-${i}`)
  const kept = markRead(many, [])
  assert.equal(kept.length, 60)
  assert.equal(kept.at(-1), 'id-99')
  assert.ok(!kept.includes('id-0'))
  assert.deepEqual(markRead(['id-99'], ['id-98', 'id-99']), ['id-98', 'id-99'])
})

test('damaged storage is read as nothing read', () => {
  store['talkwise.notifRead'] = '{not json'
  assert.deepEqual(readIds(), [])
  store['talkwise.notifRead'] = '{"a":1}'
  assert.deepEqual(readIds(), [])
  store['talkwise.notifRead'] = '["ok",3,null]'
  assert.deepEqual(readIds(), ['ok'])
})

test('the arena comes first: a duel to play, a friend request, then this week\'s results', () => {
  const arena = { to_play: [{ id: 7, name: 'An' }], requests: [{ friendship: 3, name: 'Binh' }], results: [{ id: 5, name: 'Chi', result: 'win' as const }, { id: 4, name: 'Dung', result: 'draw' as const }] }
  const n = buildNotices({ progress: null, due: 0, hasMascot: true, day: '2026-11-03', arena })
  assert.deepEqual(n.map((x) => [x.id, x.text, x.name, x.to]), [
    ['duel-7', 'notif.duelToPlay', 'An', 'arena'],
    ['friend-3', 'notif.friendReq', 'Binh', 'friends'],
    ['duel-done-5', 'notif.duelWin', 'Chi', 'arena'],
    ['duel-done-4', 'notif.duelDraw', 'Dung', 'arena'],
  ])
})

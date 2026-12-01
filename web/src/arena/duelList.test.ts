/// <reference types="node" />
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { codeFrom, duelGroups, hoursLeft, inviteLink, tally } from './duelList.ts'
import type { ArenaDuel } from '../types'

const duel = (id: number, d: Partial<ArenaDuel>): ArenaDuel => ({ id, status: 'waiting', mine: false, other: { id: 'x', name: 'An', avatar: null, frame: '', level: 'B1' }, source: 'B1', created_at: '', expires_at: null, my_score: null, played: false, their_played: true, their_score: null, result: null, ...d })

test('duels are sorted into mine to play, waiting and finished', () => {
  const g = duelGroups([
    duel(1, { status: 'waiting' }), // sent to me
    duel(2, { status: 'waiting', mine: true, played: true }), // I played, they have not
    duel(3, { status: 'draft', mine: true }), // I started and left it
    duel(4, { status: 'done', result: 'win' }),
    duel(5, { status: 'expired', mine: true }),
    duel(6, { status: 'declined', mine: true }),
  ])
  assert.deepEqual(g.toPlay.map((d) => d.id), [1, 3])
  assert.deepEqual(g.waiting.map((d) => d.id), [2])
  assert.deepEqual(g.done.map((d) => d.id), [4, 5, 6])
})

test('a code is read from itself or from an invite link', () => {
  assert.equal(codeFrom(' k7q2mx '), 'K7Q2MX')
  assert.equal(codeFrom('https://talkwise-tszm.onrender.com/friends/add/K7Q2MX'), 'K7Q2MX')
  assert.equal(codeFrom('talkwise.app/friends/add/ab12cd/?x=1'), 'AB12CD')
  assert.equal(codeFrom('hello there'), null)
  assert.equal(codeFrom(''), null)
  assert.equal(inviteLink('https://a.b/', 'K7Q2MX'), 'https://a.b/friends/add/K7Q2MX')
})

test('hours left and the tally of a go', () => {
  const now = Date.parse('2026-11-03T09:00:00Z')
  assert.equal(hoursLeft('2026-11-04T08:10:00Z', now), 24)
  assert.equal(hoursLeft('2026-11-03T08:00:00Z', now), 0)
  assert.equal(hoursLeft(null, now), 0)
  assert.deepEqual(tally([{ correct: true, ms: 2500 }, { correct: false, ms: 15000 }, { correct: true, ms: 4130 }]), { right: 2, seconds: 21.6 })
})

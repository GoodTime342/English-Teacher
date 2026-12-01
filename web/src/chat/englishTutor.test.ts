import assert from 'node:assert/strict'
import { test } from 'node:test'
import { attachFix, englishOf, needsRefresh, parseSse, textOf, toFix, turnBody } from './englishTutor.ts'
import type { ChatMsg } from '../types.ts'

const seg = (seq: number, lang: 'vi' | 'en', text: string) => `event: segment\ndata: ${JSON.stringify({ kind: 'segment', turn_id: 't1', seq, lang, text })}\n\n`

test('whole events are parsed and an unfinished one is kept for the next chunk', () => {
  const stream = seg(0, 'vi', 'Chào bạn.') + seg(1, 'en', 'What would you like?') + 'event: turn_end\ndata: {"kind":"turn_e'
  const { events, rest } = parseSse(stream)
  assert.deepEqual(events.map((e) => e.kind), ['segment', 'segment'])
  assert.equal(rest, 'event: turn_end\ndata: {"kind":"turn_e')
  const next = parseSse(rest + 'nd","turn_id":"t1"}\n\n')
  assert.deepEqual(next.events, [{ kind: 'turn_end', turn_id: 't1' }])
  assert.equal(next.rest, '')
})

test('chunks split anywhere give the same events', () => {
  const stream = seg(0, 'en', 'Hello!') + seg(1, 'vi', 'Bạn nói đúng rồi.') + 'event: turn_end\ndata: {"kind":"turn_end"}\n\n'
  for (let cut = 1; cut < stream.length; cut += 7) {
    const a = parseSse(stream.slice(0, cut))
    const b = parseSse(a.rest + stream.slice(cut))
    assert.deepEqual([...a.events, ...b.events].map((e) => e.kind), ['segment', 'segment', 'turn_end'])
  }
})

test('CRLF line ends, comments and lines that are not JSON are handled', () => {
  const { events } = parseSse(': keep-alive\r\n\r\ndata: not json\r\n\r\n' + seg(0, 'en', 'Hi').replace(/\n/g, '\r\n'))
  assert.deepEqual(events, [{ kind: 'segment', turn_id: 't1', seq: 0, lang: 'en', text: 'Hi' }])
})

test('the English is read aloud, the whole line is shown', () => {
  const parts = [{ lang: 'vi' as const, text: 'Chào bác.' }, { lang: 'en' as const, text: 'Good morning!' }, { lang: 'en' as const, text: 'How are you?' }]
  assert.equal(textOf(parts), 'Chào bác. Good morning! How are you?')
  assert.equal(englishOf(parts), 'Good morning! How are you?')
})

test("a noted mistake goes under the learner's latest line", () => {
  const fix = toFix({ original: 'I want coffee', corrected: "I'd like a coffee", explanation_vi: 'Lịch sự hơn.' })
  assert.deepEqual(fix, { wrong: 'I want coffee', right: "I'd like a coffee", why: 'Lịch sự hơn.' })
  const msgs: ChatMsg[] = [{ who: 'ai' as const, text: 'Hi' }, { who: 'me' as const, text: 'a' }, { who: 'me' as const, text: 'b' }, { who: 'ai' as const, text: '' }]
  const out = attachFix(msgs, fix)
  assert.equal(out[2].fix, fix)
  assert.equal(out[1].fix, undefined)
  assert.equal(msgs[2].fix, undefined) // not changed in place
  assert.equal(attachFix([{ who: 'ai', text: 'x' }], fix).length, 1)
})

test('the token is renewed in its last minute', () => {
  const now = Date.parse('2026-11-27T09:00:00Z')
  assert.equal(needsRefresh({ url: '', token: '', expires_at: '2026-11-27T09:05:00+00:00' }, now), false)
  assert.equal(needsRefresh({ url: '', token: '', expires_at: '2026-11-27T09:00:30+00:00' }, now), true)
})

test('a turn carries the teacher the learner switched to, and only then', () => {
  assert.deepEqual(turnBody('Hi', 't1'), { text: 'Hi', turn_id: 't1' })
  assert.deepEqual(turnBody('Hi', 't2', 'minh'), { text: 'Hi', turn_id: 't2', persona_id: 'minh' })
  assert.deepEqual(turnBody(null, 't0'), { turn_id: 't0' })
})

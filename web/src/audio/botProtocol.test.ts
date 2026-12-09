import test from 'node:test'
import assert from 'node:assert/strict'
import { requestBody, serverEvent, type BotEventHandlers, type BotMistake } from './botProtocol.ts'
import type { Scenario, Segment } from '../types'

const SCENARIO = { id: 'cafe-order' } as Scenario

test('a chat of the AI teacher service names its session and teacher', () => {
  assert.deepEqual(requestBody({ level: 'A2', scenario: SCENARIO, uiLang: 'vi', pace: 'Slow', sessionId: 's-1', teacherId: 'lan' }), {
    level: 'A2', scenario: 'cafe-order', ui_lang: 'vi', pace: 'slow', session_id: 's-1', persona_id: 'lan',
  })
})

test('a call without a session sends only the legacy fields', () => {
  assert.deepEqual(requestBody({ level: 'B1' }), { level: 'B1', scenario: undefined, ui_lang: 'en', pace: 'normal' })
})

test('listen-only asks the recogniser to detect the language for Vietnamese learners', () => {
  assert.deepEqual(requestBody({ level: 'A1', mode: 'stt', uiLang: 'vi' }), { mode: 'stt', level: 'A1', ui_lang: 'vi', language: 'auto' })
  assert.equal(requestBody({ level: 'A1', mode: 'stt' }).language, 'en')
})

function collect() {
  const got: { segments: Segment[]; mistakes: BotMistake[]; locks: boolean[] } = { segments: [], mistakes: [], locks: [] }
  const h: BotEventHandlers = {
    onSegment: (s) => got.segments.push(s),
    onMistake: (m) => got.mistakes.push(m),
    onMicLocked: (l) => got.locks.push(l),
  }
  return { got, h }
}

test('the bot events reach their handlers', () => {
  const { got, h } = collect()
  serverEvent(h, { type: 'subtitle', segment_id: 3, lang: 'vi', text: 'Chào em!', slow: false })
  serverEvent(h, { type: 'mistake', kind: 'grammar', original: 'I go', corrected: 'I went', explanation: 'Quá khứ.' })
  serverEvent(h, { type: 'mic_state', locked: true, reason: 'bot_speaking' })
  assert.deepEqual(got, {
    segments: [{ lang: 'vi', text: 'Chào em!' }],
    mistakes: [{ original: 'I go', corrected: 'I went', explanation: 'Quá khứ.' }],
    locks: [true],
  })
})

test('unknown or malformed events are ignored', () => {
  const { got, h } = collect()
  for (const d of [null, 'x', { type: 'board', text: 'cat' }, { type: 'subtitle', lang: 'fr', text: 'Salut' }, { type: 'mic_state', locked: 'yes' }]) serverEvent(h, d)
  assert.deepEqual(got, { segments: [], mistakes: [], locks: [] })
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { scriptedAssistant, scriptedReply } from './chatReply.ts'

const cafe = { replies: ['What size would you like?', 'Anything to eat?', 'Anything else?'] }
const me = (...texts: string[]) => texts.map((text) => ({ who: 'me' as const, text }))

test('it walks through the scenario lines as the learner speaks, and stays on the last one', () => {
  assert.equal(scriptedReply(cafe, me("I'd like a coffee")), 'What size would you like?')
  assert.equal(scriptedReply(cafe, me('a', 'b')), 'Anything to eat?')
  assert.equal(scriptedReply(cafe, me('a', 'b', 'c', 'd', 'e')), 'Anything else?')
})

test('greetings, thanks and "how are you" are answered', () => {
  assert.equal(scriptedReply(cafe, me('Hello there')), 'Hello! Nice to meet you. What size would you like?')
  assert.ok(scriptedReply(cafe, me('a', 'Thanks a lot')).startsWith("You're welcome!"))
  assert.ok(scriptedReply(cafe, me('How are you?')).startsWith("I'm doing well"))
})

test('no English asks to repeat, and a scenario without lines still answers', () => {
  assert.match(scriptedReply(cafe, me('???')), /say it again in English/)
  assert.ok(scriptedReply({}, me('I like tea')).length > 5)
})

test('the offline assistant greets, thanks and says what it needs', () => {
  assert.match(scriptedAssistant('Hello!'), /^Hello! I'm Emma/)
  assert.match(scriptedAssistant('thanks'), /^You're welcome/)
  assert.match(scriptedAssistant('what does rude mean'), /Connect to the server/)
})

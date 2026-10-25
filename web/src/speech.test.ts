import test from 'node:test'
import assert from 'node:assert/strict'
import { matchesAccent, pickVoice, type VoiceInfo } from './speech.ts'

const v = (name: string, lang: string, localService = true, def = false): VoiceInfo => ({ name, lang, voiceURI: `uri:${name}`, localService, default: def })

test('matchesAccent reads the language tags voices really use', () => {
  for (const l of ['en-GB', 'en_GB', 'EN-gb', 'en-UK']) assert.ok(matchesAccent(l, 'uk'), l)
  for (const l of ['en-US', 'en_US', 'en-us']) assert.ok(matchesAccent(l, 'us'), l)
  for (const l of ['en-AU', 'en-IN', 'en', 'fr-FR', 'en-GB-oxendict']) assert.ok(!matchesAccent(l, 'uk') && !matchesAccent(l, 'us'), l)
  assert.ok(!matchesAccent('en-US', 'uk') && !matchesAccent('en-GB', 'us'))
})

test('pickVoice takes a voice of the accent and nothing of another', () => {
  const voices = [v('Samantha', 'en-US'), v('Daniel', 'en-GB'), v('Karen', 'en-AU')]
  assert.equal(pickVoice(voices, 'uk')?.name, 'Daniel')
  assert.equal(pickVoice(voices, 'us')?.name, 'Samantha')
  assert.equal(pickVoice([v('Karen', 'en-AU')], 'uk'), undefined)
  assert.equal(pickVoice([], 'us'), undefined)
})

test('pickVoice prefers the learner\'s choice, then a device voice, then the default', () => {
  const voices = [v('Google UK English Female', 'en-GB', false), v('Daniel', 'en-GB', true), v('Serena', 'en-GB', true, true), v('Online', 'en-GB', false, true)]
  assert.equal(pickVoice(voices, 'uk', 'uri:Google UK English Female')?.name, 'Google UK English Female') // their own choice
  assert.equal(pickVoice(voices, 'uk', 'uri:Samantha')?.name, 'Serena') // a choice of another accent does not count
  assert.equal(pickVoice(voices, 'uk')?.name, 'Serena') // built in and default
  assert.equal(pickVoice(voices.filter((x) => x.name !== 'Serena'), 'uk')?.name, 'Daniel') // built in
  assert.equal(pickVoice(voices.filter((x) => !x.localService), 'uk')?.name, 'Online') // default
  assert.equal(pickVoice(voices.filter((x) => x.name === 'Google UK English Female'), 'uk')?.name, 'Google UK English Female') // the only one
})

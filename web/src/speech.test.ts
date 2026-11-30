import test from 'node:test'
import assert from 'node:assert/strict'
import { availableSlots, DEFAULT_SLOT, matchesAccent, parseSlot, pickVoice, slotKey, VOICE_SLOTS, voiceForAccent, voiceForChoice, voiceForSlot, voiceGender, type VoiceInfo } from './speech.ts'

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

test('voiceGender reads what voices are really called', () => {
  const female = ['Samantha', 'Serena', 'Karen', 'Google UK English Female', 'Microsoft Zira Desktop - English (United States)', 'Microsoft Hazel - English (United Kingdom)', 'Google US English', 'Female English voice']
  const male = ['Daniel', 'Alex', 'Google UK English Male', 'Microsoft David Desktop - English (United States)', 'Microsoft George - English (United Kingdom)', 'Fred', 'Male English voice']
  for (const n of female) assert.equal(voiceGender({ name: n }), 'female', n)
  for (const n of male) assert.equal(voiceGender({ name: n }), 'male', n)
  for (const n of ['', 'Online', 'Voice 12', 'English United Kingdom', 'Google हिन्दी']) assert.equal(voiceGender({ name: n }), null, n)
})

test('"Female" is not mistaken for "male" or the other way round', () => {
  assert.equal(voiceGender({ name: 'Google UK English Female' }), 'female')
  assert.equal(voiceGender({ name: 'Google UK English Male' }), 'male')
  assert.equal(voiceGender({ name: 'Normal Alexandra' }), null) // part of a longer word is not a name
})

test('the four choices are woman or man, British or American', () => {
  assert.deepEqual(VOICE_SLOTS.map(slotKey), ['female-us', 'female-uk', 'male-us', 'male-uk'])
  assert.equal(slotKey(DEFAULT_SLOT), 'female-us')
  assert.deepEqual(parseSlot('male-uk'), { gender: 'male', accent: 'uk' })
  for (const bad of [null, undefined, '', 'Daniel', 'uri:Daniel', 'female', 'male-au', 'MALE-UK']) assert.equal(parseSlot(bad), null, String(bad))
})

const device = [v('Samantha', 'en-US'), v('Daniel', 'en-GB'), v('Serena', 'en-GB'), v('Alex', 'en-US'), v('Karen', 'en-AU'), v('Online Voice', 'en-US')]

test('each choice gets a voice of that gender and accent', () => {
  assert.equal(voiceForSlot(device, { gender: 'female', accent: 'us' })?.name, 'Samantha')
  assert.equal(voiceForSlot(device, { gender: 'female', accent: 'uk' })?.name, 'Serena')
  assert.equal(voiceForSlot(device, { gender: 'male', accent: 'us' })?.name, 'Alex')
  assert.equal(voiceForSlot(device, { gender: 'male', accent: 'uk' })?.name, 'Daniel')
})

test('a voice whose gender is not known is never given to a choice', () => {
  const only = [v('Online Voice', 'en-US')]
  assert.equal(voiceForSlot(only, { gender: 'female', accent: 'us' }), undefined)
  assert.equal(voiceForSlot(only, { gender: 'male', accent: 'us' }), undefined)
})

test('availableSlots says which of the four this device has', () => {
  assert.deepEqual(availableSlots(device), { 'female-us': true, 'female-uk': true, 'male-us': true, 'male-uk': true })
  assert.deepEqual(availableSlots([v('Daniel', 'en-GB'), v('Samantha', 'en-US')]), { 'female-us': true, 'female-uk': false, 'male-us': false, 'male-uk': true })
  assert.deepEqual(availableSlots([]), { 'female-us': false, 'female-uk': false, 'male-us': false, 'male-uk': false })
})

test('a device voice is preferred within a choice, then the default one', () => {
  const two = [v('Samantha', 'en-US', false), v('Allison', 'en-US', true), v('Ava', 'en-US', true, true)]
  assert.equal(voiceForSlot(two, { gender: 'female', accent: 'us' })?.name, 'Ava')
  assert.equal(voiceForSlot(two.slice(0, 2), { gender: 'female', accent: 'us' })?.name, 'Allison')
  assert.equal(voiceForSlot(two.slice(0, 1), { gender: 'female', accent: 'us' })?.name, 'Samantha')
})

test('with no choice made the voice is a woman with an American accent', () => {
  assert.equal(voiceForChoice(device, null)?.name, 'Samantha')
})

test('a choice the device cannot make falls back to the nearest voice, never to nothing when there is one', () => {
  const dan = v('Daniel', 'en-GB')
  const sam = v('Samantha', 'en-US')
  assert.equal(voiceForChoice([dan, sam], { gender: 'male', accent: 'us' })?.name, 'Daniel') // the same gender, the other accent
  assert.equal(voiceForChoice([sam], { gender: 'female', accent: 'uk' })?.name, 'Samantha')
  assert.equal(voiceForChoice([dan], { gender: 'female', accent: 'uk' })?.name, 'Daniel') // the other gender, the same accent
  assert.equal(voiceForChoice([dan], { gender: 'female', accent: 'us' })?.name, 'Daniel') // the other gender and accent
  assert.equal(voiceForChoice([v('Online Voice', 'en-US')], null), undefined) // nothing it can place: the browser's own voice
  assert.equal(voiceForChoice([], { gender: 'male', accent: 'uk' }), undefined)
})

test('the UK and US buttons keep the chosen gender, and still speak when the gender is missing', () => {
  assert.equal(voiceForAccent(device, 'uk', { gender: 'male', accent: 'us' })?.name, 'Daniel') // a man's British voice
  assert.equal(voiceForAccent(device, 'uk', { gender: 'female', accent: 'us' })?.name, 'Serena')
  assert.equal(voiceForAccent(device, 'us', { gender: 'male', accent: 'uk' })?.name, 'Alex')
  assert.equal(voiceForAccent([v('Samantha', 'en-US')], 'us', { gender: 'male', accent: 'us' })?.name, 'Samantha') // no man: any American voice
  assert.equal(voiceForAccent([v('Daniel', 'en-GB')], 'us', null), undefined) // nothing American at all
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { SOURCES, picturesSetsIn } from './credits.ts'

test('picturesSetsIn names the sets whose pictures are on the page', () => {
  const ar = 'https://static.arasaac.org/pictograms/2462/2462_300.png'
  const om = 'https://cdn.jsdelivr.net/gh/hfg-gmuend/openmoji@17.0.0/color/svg/1F436.svg'
  assert.deepEqual(picturesSetsIn([ar]), ['arasaac'])
  assert.deepEqual(picturesSetsIn([om, null, undefined]), ['openmoji'])
  assert.deepEqual(picturesSetsIn([om, ar, ar]), ['arasaac', 'openmoji']) // always in the same order
})

test('pictures from anywhere else, or none, need no credit line', () => {
  assert.deepEqual(picturesSetsIn([]), [])
  assert.deepEqual(picturesSetsIn([null, '', '/api/dev-uploads/words/x/y.webp', 'https://example.com/a.png']), [])
  assert.deepEqual(picturesSetsIn(['https://static.arasaac.org.evil.example/x.png']), []) // the host must match exactly, with the slash
})

test('every source says what it is used for, who made it, its licence and where to find it', () => {
  assert.equal(new Set(SOURCES.map((s) => s.id)).size, SOURCES.length)
  for (const s of SOURCES) {
    assert.ok(s.name && s.licence && s.use.startsWith('src.'), s.id)
    assert.match(s.url, /^https?:\/\//, s.id)
    if (s.licenceUrl) assert.match(s.licenceUrl, /^https:\/\//, s.id)
  }
})

test('the sources the app relies on are all credited', () => {
  const ids = SOURCES.map((s) => s.id)
  for (const need of ['vi-meanings', 'cefr', 'wordnet', 'cmudict', 'sets', 'arasaac', 'openmoji', 'openverse', 'globalvoices', 'nasa', 'papers', 'gemini', 'claude']) assert.ok(ids.includes(need), need)
})

test('the licences that ask for credit name the author and link to the licence', () => {
  for (const s of SOURCES.filter((x) => x.licence.startsWith('CC BY'))) assert.ok(s.licenceUrl, `${s.id} links to its licence`)
})

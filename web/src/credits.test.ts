import test from 'node:test'
import assert from 'node:assert/strict'
import { picturesSetsIn } from './credits.ts'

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

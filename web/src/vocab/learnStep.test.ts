import assert from 'node:assert/strict'
import test from 'node:test'
import { gapExample, shuffled, splitExample, typedRight } from './learnStep.ts'

test('the word is found in its example, also inflected, and split around', () => {
  assert.deepEqual(splitExample('arraign', 'The suspect will be arraigned in court.'), { before: 'The suspect will be ', token: 'arraigned', after: ' in court.' })
  assert.equal(splitExample('arraign', 'Nothing here.'), null)
  assert.equal(splitExample('arraign', ''), null)
})

test('the gap replaces the word in the example', () => {
  assert.equal(gapExample('filing', 'According to recent tax filings, revenue grew.'), 'According to recent tax ____, revenue grew.')
  assert.equal(gapExample('filing', 'No such word.'), '')
})

test('typing the word right moves on: exact, any case, or one letter off in a long word', () => {
  assert.equal(typedRight('Arraign', 'arraign'), true)
  assert.equal(typedRight('arrain', 'arraign'), true)
  assert.equal(typedRight('arrest', 'arraign'), false)
  assert.equal(typedRight('', 'arraign'), false)
  assert.equal(typedRight('cat', 'cut'), false) // a short word must be exact
})

test('shuffled keeps every item and does not change the original', () => {
  const a = [1, 2, 3, 4, 5]
  const s = shuffled(a, () => 0.3)
  assert.deepEqual([...s].sort(), a)
  assert.deepEqual(a, [1, 2, 3, 4, 5])
})

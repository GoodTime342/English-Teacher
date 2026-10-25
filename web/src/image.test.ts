import test from 'node:test'
import assert from 'node:assert/strict'
import { fitWithin, imageProblem } from './image.ts'

test('fitWithin shrinks the long side to the limit and keeps the shape', () => {
  assert.deepEqual(fitWithin(4000, 3000, 480), { width: 480, height: 360 })
  assert.deepEqual(fitWithin(3000, 4000, 480), { width: 360, height: 480 })
  assert.deepEqual(fitWithin(100, 100, 480), { width: 100, height: 100 }) // never enlarged
  assert.deepEqual(fitWithin(10000, 1, 480), { width: 480, height: 1 }) // never zero
})

test('imageProblem reads codes from the API and from the shrinking step', () => {
  assert.equal(imageProblem(new Error('422 {"detail":"image_too_big"}')), 'image_too_big')
  assert.equal(imageProblem(new Error('503 {"detail":"images_disabled"}')), 'images_disabled')
  assert.equal(imageProblem(new Error('image_unreadable')), 'image_unreadable')
  assert.equal(imageProblem(new Error('500 oops')), 'upload_failed')
  assert.equal(imageProblem('network down'), 'upload_failed')
})

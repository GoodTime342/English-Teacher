import test from 'node:test'
import assert from 'node:assert/strict'
import { returnedOrder, vnd } from './billingUi.ts'

test('money is written with dots and the dong sign', () => {
  assert.equal(vnd(49000).replace(/\s/g, ' '), '49.000 ₫')
  assert.equal(vnd(129000 / 150).replace(/\s/g, ' '), '860 ₫')
})

test('the order PayOS sends the learner back with', () => {
  assert.deepEqual(returnedOrder('?order=123456789012'), { code: 123456789012, cancelled: false })
  assert.deepEqual(returnedOrder('?order=42&cancel=1'), { code: 42, cancelled: true })
  assert.equal(returnedOrder(''), null)
  assert.equal(returnedOrder('?order=abc'), null)
  assert.equal(returnedOrder('?order=-5'), null)
})

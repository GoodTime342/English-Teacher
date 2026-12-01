import test from 'node:test'
import assert from 'node:assert/strict'
import { greetKey } from './greeting.ts'

test('morning from 5 to 11, afternoon from 12 to 17, evening from 18 to 21', () => {
  for (const h of [5, 8, 11]) assert.equal(greetKey(h), 'greet.morning', String(h))
  for (const h of [12, 15, 17]) assert.equal(greetKey(h), 'greet.afternoon', String(h))
  for (const h of [18, 20, 21]) assert.equal(greetKey(h), 'greet.evening', String(h))
})

test('late at night, and after midnight, is not "good morning"', () => {
  for (const h of [22, 23, 0, 1, 3, 4]) assert.equal(greetKey(h), 'greet.night', String(h))
})

test('every hour of the day has a greeting', () => {
  for (let h = 0; h < 24; h++) assert.ok(greetKey(h).startsWith('greet.'))
})

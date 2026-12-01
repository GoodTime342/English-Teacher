import assert from 'node:assert/strict'
import test from 'node:test'
import { expandEmail, isBareName, isLocalPart } from './gmailHint.ts'

test('a bare name gets @gmail.com, an address with an @ stays as typed', () => {
  assert.equal(expandEmail('lan.tran'), 'lan.tran@gmail.com')
  assert.equal(expandEmail('  Lan_Tran+edu  '), 'Lan_Tran+edu@gmail.com')
  assert.equal(expandEmail('lan@school.vn'), 'lan@school.vn')
  assert.equal(expandEmail(' lan@GMAIL.com '), 'lan@GMAIL.com')
  assert.equal(expandEmail('lan@'), 'lan@') // an unfinished address is left to be refused, not completed
  assert.equal(expandEmail('@gmail.com'), '@gmail.com')
})

test('what is not a name is not completed', () => {
  for (const v of ['', '   ', 'lan tran', 'lan!', '.lan', 'a'.repeat(65)]) assert.equal(expandEmail(v), v.trim(), JSON.stringify(v))
})

test('a bare name is recognised while typing', () => {
  assert.equal(isBareName('lan'), true)
  assert.equal(isBareName('lan@'), false)
  assert.equal(isBareName(''), false)
  assert.equal(isLocalPart('1lan'), true)
  assert.equal(isLocalPart('-lan'), false)
})

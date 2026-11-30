import test from 'node:test'
import assert from 'node:assert/strict'
import { englishUnder, isVi, meaningOf, sameLanguage } from './meaning.ts'

const both = { definition: ' To go fast. ', definition_vi: ' chạy ' }

test('the Vietnamese meaning comes first, then the English one, then nothing', () => {
  assert.equal(meaningOf(both), 'chạy')
  assert.equal(meaningOf({ definition: ' Not polite. ' }), 'Not polite.')
  assert.equal(meaningOf({ definition: '', definition_vi: null }), '')
  assert.equal(meaningOf({ definition: '', definition_vi: 'thô lỗ' }), 'thô lỗ') // a word with only a Vietnamese meaning
  assert.equal(meaningOf({ definition: 'x', definition_vi: '   ' }), 'x') // blank counts as none
})

test('the English meaning is shown under the Vietnamese one only when there is both', () => {
  assert.equal(englishUnder(both), 'To go fast.')
  assert.equal(englishUnder({ definition: 'To go fast.' }), '')
  assert.equal(englishUnder({ definition: '', definition_vi: 'chạy' }), '')
})

test('words are of the same language when both or neither have a Vietnamese meaning', () => {
  assert.ok(isVi(both) && !isVi({ definition: 'x' }))
  assert.ok(sameLanguage(both, { definition: '', definition_vi: 'a' }))
  assert.ok(sameLanguage({ definition: 'a' }, { definition: 'b', definition_vi: null }))
  assert.ok(!sameLanguage(both, { definition: 'b' }))
})

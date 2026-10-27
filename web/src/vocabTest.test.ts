import test from 'node:test'
import assert from 'node:assert/strict'
import { columnsOf, fakesTicked, markerAt, sizeText, toAnswers } from './vocabTest.ts'

const LEVELS = [{ level: 'A1', from: 0 }, { level: 'A2', from: 1000 }, { level: 'B1', from: 2000 }, { level: 'B2', from: 3500 }, { level: 'C1', from: 5500 }, { level: 'C2', from: 8500 }] as const

test('columns are filled one after the other', () => {
  assert.deepEqual(columnsOf([1, 2, 3, 4, 5, 6, 7], 4), [[1, 2], [3, 4], [5, 6], [7]])
  assert.deepEqual(columnsOf([1, 2], 4), [[1], [2]])
  assert.deepEqual(columnsOf([], 4), [])
})

test('the marker moves along six equal parts', () => {
  const m = (n: number) => markerAt(n, [...LEVELS], 20000)
  assert.equal(m(0), 0)
  assert.equal(m(500), 8.3) // half way through A1
  assert.equal(m(1000), 16.7) // the start of A2
  assert.equal(m(8500), 83.3)
  assert.equal(m(20000), 100)
  assert.equal(m(99999), 100)
  assert.equal(markerAt(5, [], 10), 0)
})

test('sizes are rounded to 50 and say when the list ran out', () => {
  assert.equal(sizeText(4217, false, 'en-US'), '4,200')
  assert.equal(sizeText(4226, false, 'en-US'), '4,250')
  assert.equal(sizeText(42, false, 'en-US'), '42')
  assert.equal(sizeText(20000, true, 'en-US'), '20,000+')
})

test('answers carry the ticks, and made-up ticks are counted', () => {
  const words = [{ word: 'cat', fake: false }, { word: 'blorish', fake: true }, { word: 'dog', fake: false }]
  const a = toAnswers(words, new Set(['cat', 'blorish']))
  assert.deepEqual(a.map((x) => x.ticked), [true, true, false])
  assert.equal(fakesTicked(a), 1)
})

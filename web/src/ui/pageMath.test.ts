import assert from 'node:assert/strict'
import test from 'node:test'
import { clampPage, pageButtons, pageCount, pageRange, pageSlice } from './pageMath.ts'

test('a list has at least one page and a partial last page counts', () => {
  assert.equal(pageCount(0, 20), 1)
  assert.equal(pageCount(20, 20), 1)
  assert.equal(pageCount(21, 20), 2)
  assert.equal(pageCount(43, 20), 3)
})

test('a page number is held within the pages that exist', () => {
  assert.equal(clampPage(0, 43, 20), 1)
  assert.equal(clampPage(9, 43, 20), 3)
  assert.equal(clampPage(Number.NaN, 43, 20), 1)
})

test('a page holds its own items', () => {
  const items = Array.from({ length: 43 }, (_, i) => i + 1)
  assert.deepEqual(pageSlice(items, 1, 20), items.slice(0, 20))
  assert.deepEqual(pageSlice(items, 3, 20), [41, 42, 43])
  assert.deepEqual(pageSlice(items, 99, 20), [41, 42, 43]) // past the end: the last page
  assert.deepEqual(pageSlice([], 1, 20), [])
})

test('the range says where the page stands', () => {
  assert.deepEqual(pageRange(2, 43, 20), { from: 21, to: 40 })
  assert.deepEqual(pageRange(3, 43, 20), { from: 41, to: 43 })
  assert.deepEqual(pageRange(1, 0, 20), { from: 0, to: 0 })
})

test('few pages are all shown, many are shortened with a gap', () => {
  assert.deepEqual(pageButtons(1, 1), [1])
  assert.deepEqual(pageButtons(3, 7), [1, 2, 3, 4, 5, 6, 7])
  assert.deepEqual(pageButtons(1, 20), [1, 2, '…', 20])
  assert.deepEqual(pageButtons(10, 20), [1, '…', 9, 10, 11, '…', 20])
  assert.deepEqual(pageButtons(20, 20), [1, '…', 19, 20])
  assert.deepEqual(pageButtons(4, 20), [1, 2, 3, 4, 5, '…', 20]) // one page left out is shown, not hidden by a gap
})

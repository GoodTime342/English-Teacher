import assert from 'node:assert/strict'
import { test } from 'node:test'
import { appendPage, nextOffset } from './newsPaging.ts'

const row = (id: number, hidden = false) => ({ id, hidden })

test('articles pushed onto the next page by newer ones are not shown twice', () => {
  assert.deepEqual(appendPage([row(3), row(2)], [row(2), row(1)]).map((r) => r.id), [3, 2, 1])
})

test('one hidden under a filter no longer counts towards where the next page starts', () => {
  const rows = [row(3), row(2, true), row(1)]
  assert.equal(nextOffset(rows, 'all'), 3)
  assert.equal(nextOffset(rows, 'shown'), 2)
  assert.equal(nextOffset(rows, 'hidden'), 1)
})

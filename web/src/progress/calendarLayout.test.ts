/// <reference types="node" />
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dayLevel, layoutCalendar, weekdayIndex, type Day } from './calendarLayout.ts'

/** `count` consecutive days starting at `start` (YYYY-MM-DD), 0 minutes each. */
function run(start: string, count: number): Day[] {
  const out: Day[] = []
  const d = new Date(`${start}T12:00:00`)
  for (let i = 0; i < count; i++) {
    out.push({ date: new Date(d.getTime() + i * 86400000).toLocaleDateString('en-CA'), minutes: 0 }) // en-CA prints YYYY-MM-DD
  }
  return out
}

test('weekdayIndex runs Monday to Sunday', () => {
  assert.equal(weekdayIndex('2026-10-19'), 0) // a Monday
  assert.equal(weekdayIndex('2026-10-21'), 2)
  assert.equal(weekdayIndex('2026-10-25'), 6) // a Sunday
})

test('every day lands in the row of its weekday, whichever day the calendar starts on', () => {
  for (let offset = 0; offset < 14; offset++) {
    const start = new Date(2026, 6, 1 + offset).toLocaleDateString('en-CA')
    const { cells } = layoutCalendar(run(start, 84))
    cells.forEach((c, i) => {
      if (c) assert.equal(i % 7, weekdayIndex(c.date), `${c.date} is in row ${i % 7}`)
    })
  }
})

test('a calendar starting on a Monday has no padding and exactly 12 columns', () => {
  const { cells, columns } = layoutCalendar(run('2026-08-03', 84))
  assert.equal(cells[0]?.date, '2026-08-03')
  assert.equal(columns, 12)
  assert.equal(cells.length, 84)
})

test('padding goes in front, and a late-week start needs a thirteenth column', () => {
  const wed = layoutCalendar(run('2026-08-05', 84)) // Wednesday: two empty cells first
  assert.equal(wed.cells[0], null)
  assert.equal(wed.cells[1], null)
  assert.equal(wed.cells[2]?.date, '2026-08-05')
  assert.equal(wed.columns, 13)
  const sun = layoutCalendar(run('2026-08-09', 84)) // Sunday: six empty cells first
  assert.equal(sun.cells.filter((c) => c === null).length, 6)
  assert.equal(sun.cells.length, 90)
  assert.equal(sun.columns, 13)
})

test('every real day is kept, in order, exactly once', () => {
  const days = run('2026-08-05', 84)
  assert.deepEqual(layoutCalendar(days).cells.filter((c) => c !== null), days)
})

test('an empty calendar lays out as nothing', () => {
  assert.deepEqual(layoutCalendar([]), { cells: [], columns: 0 })
})

test('dayLevel shades by minutes spoken', () => {
  assert.deepEqual([0, 0.4, 4.9, 5, 9.9, 10, 19.9, 20, 120].map(dayLevel), [0, 1, 1, 2, 2, 3, 3, 4, 4])
  assert.equal(dayLevel(-1), 0)
})

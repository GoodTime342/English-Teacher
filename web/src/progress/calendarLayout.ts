// Layout maths for the practice calendar. Pure, so it is tested on its own (src/progress/calendarLayout.test.ts).
export type Day = { date: string; minutes: number }

/** 0 = nothing, then four shades by minutes spoken that day. */
export const dayLevel = (minutes: number) => (minutes <= 0 ? 0 : minutes < 5 ? 1 : minutes < 10 ? 2 : minutes < 20 ? 3 : 4)

/** Monday is 0 ... Sunday is 6 for a date written as YYYY-MM-DD. */
export const weekdayIndex = (date: string) => (new Date(`${date}T12:00:00`).getDay() + 6) % 7

/**
 * Cells in column-major order for a 7-row grid whose columns are weeks (Monday on top). Empty cells (null) pad the
 * first week so every day lands in the row of its weekday.
 */
export function layoutCalendar(days: Day[]): { cells: (Day | null)[]; columns: number } {
  if (days.length === 0) return { cells: [], columns: 0 }
  const cells: (Day | null)[] = [...Array<null>(weekdayIndex(days[0].date)).fill(null), ...days]
  return { cells, columns: Math.ceil(cells.length / 7) }
}

/** Loading the news list a page at a time, while it changes under the reader: a reading of the feeds puts new articles on top (the next page
 *  then starts with some already shown), and hiding one under the "shown" or "hidden" filter takes it out of what the server counts. */

export type Filter = 'all' | 'shown' | 'hidden'
type Row = { id: number; hidden: boolean }

/** Where the next page starts: after the rows on screen that the server still lists under this filter. */
export const nextOffset = (rows: Row[], show: Filter) => rows.filter((r) => show === 'all' || r.hidden === (show === 'hidden')).length

/** The rows with the next page after them, each article once. */
export function appendPage<T extends Row>(rows: T[], page: T[]): T[] {
  const have = new Set(rows.map((r) => r.id))
  return [...rows, ...page.filter((r) => !have.has(r.id))]
}

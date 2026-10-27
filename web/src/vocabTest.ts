// The vocabulary-size test: the words come from the API in two phases; this is the part that needs no server (layout and reading the result).
import type { Level } from './types'

export type TestWord = { word: string; fake: boolean }
export type TestAnswer = TestWord & { ticked: boolean }
export type TestLevel = { level: Level; from: number }

/** The answers for the server: every word shown so far and whether it was ticked. */
export const toAnswers = (words: TestWord[], ticked: ReadonlySet<string>): TestAnswer[] => words.map((w) => ({ ...w, ticked: ticked.has(w.word) }))

/** The words split into `n` columns, filled one after the other, so that reading down a column goes from the commoner to the rarer words. */
export function columnsOf<T>(items: T[], n: number): T[][] {
  const per = Math.max(1, Math.ceil(items.length / n))
  return Array.from({ length: n }, (_, i) => items.slice(i * per, (i + 1) * per)).filter((c) => c.length)
}

/** Where a size falls on a bar split in six equal parts, one per level: 0 to 100 (%). The last part runs to `top` words. */
export function markerAt(size: number, levels: TestLevel[], top: number): number {
  if (!levels.length) return 0
  const s = Math.max(0, Math.min(size, top))
  let i = levels.length - 1
  while (i > 0 && s < levels[i].from) i--
  const end = i + 1 < levels.length ? levels[i + 1].from : Math.max(top, levels[i].from + 1)
  const within = (s - levels[i].from) / Math.max(1, end - levels[i].from)
  return Math.round(((i + Math.min(1, within)) / levels.length) * 1000) / 10
}

/** A size to show: rounded to the nearest 50 (the test cannot be more exact), "20,000+" when it is the end of the list. */
export function sizeText(size: number, capped: boolean, locale: string): string {
  const rounded = size < 100 ? size : Math.round(size / 50) * 50
  return rounded.toLocaleString(locale) + (capped ? '+' : '')
}

/** How many made-up words were ticked (for the note under the result). */
export const fakesTicked = (answers: TestAnswer[]): number => answers.filter((a) => a.fake && a.ticked).length

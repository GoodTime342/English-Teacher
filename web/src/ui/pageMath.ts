// Paging a long list: pure helpers (tested in pageMath.test.ts), used with ui/Pagination.tsx.

export const PAGE_SIZES = [20, 50, 100] as const
export const DEFAULT_PAGE_SIZE = 20

/** How many pages `total` items make (at least one, so an empty list still has a page 1). */
export const pageCount = (total: number, size: number): number => Math.max(1, Math.ceil(total / Math.max(1, size)))

/** `page` (counted from 1) held within what exists. */
export const clampPage = (page: number, total: number, size: number): number => Math.min(Math.max(1, Math.trunc(page) || 1), pageCount(total, size))

/** The items of one page. */
export function pageSlice<T>(items: readonly T[], page: number, size: number): T[] {
  const p = clampPage(page, items.length, size)
  return items.slice((p - 1) * size, p * size)
}

/** The numbers to show under a list: the first and last page, the current one and its neighbours, and "…" where pages are left out. */
export function pageButtons(page: number, pages: number): (number | '…')[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1)
  const keep = new Set([1, pages, page - 1, page, page + 1].filter((n) => n >= 1 && n <= pages))
  const out: (number | '…')[] = []
  let last = 0
  for (const n of [...keep].sort((a, b) => a - b)) {
    if (n - last === 2) out.push(last + 1) // a single page left out: show it, not "…"
    else if (n - last > 2) out.push('…')
    out.push(n)
    last = n
  }
  return out
}

/** "21–40 of 43": where this page stands. */
export function pageRange(page: number, total: number, size: number): { from: number; to: number } {
  if (total === 0) return { from: 0, to: 0 }
  const p = clampPage(page, total, size)
  return { from: (p - 1) * size + 1, to: Math.min(total, p * size) }
}

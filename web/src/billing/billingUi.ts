/** 49000 -> "49.000 ₫" (the Billing page's money format) */
export const vnd = (n: number) => `${new Intl.NumberFormat('vi-VN').format(Math.round(n))} ₫`

/** What PayOS's page sent the learner back with: /billing?order=<code> (&cancel=1 when they pressed cancel). */
export function returnedOrder(search: string): { code: number; cancelled: boolean } | null {
  const q = new URLSearchParams(search)
  const code = Number(q.get('order'))
  return Number.isSafeInteger(code) && code > 0 ? { code, cancelled: q.get('cancel') === '1' } : null
}


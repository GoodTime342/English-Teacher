// Marking the words worth learning in an article: a paragraph is cut into pieces, and a piece is a word to mark when its spelling is
// one of the `forms` the server found in the article for a dictionary word. Pure, so it is tested (highlight.test.ts).

export type Piece = { text: string; id?: number }

const WORD = /[A-Za-z]+(?:['’][A-Za-z]+)?/g

/** `forms` maps a lower case spelling to the id of the dictionary word it belongs to. */
export function pieces(text: string, forms: ReadonlyMap<string, number>): Piece[] {
  const out: Piece[] = []
  let at = 0
  for (const m of text.matchAll(WORD)) {
    const id = forms.get(m[0].toLowerCase().replace('’', "'"))
    if (id === undefined) continue
    if (m.index! > at) out.push({ text: text.slice(at, m.index) })
    out.push({ text: m[0], id })
    at = m.index! + m[0].length
  }
  if (at < text.length) out.push({ text: text.slice(at) })
  return out.length ? out : [{ text }]
}

/** A map of spelling -> word id from the words the server suggested. */
export function formsMap(words: { id: number; forms: string[] }[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const w of words) for (const f of w.forms) if (!m.has(f)) m.set(f, w.id)
  return m
}

/** How long ago, in hours or days (the largest whole unit), in the language asked. */
export const shortAgo = (iso: string, now = Date.now(), locale = 'en') => {
  const hours = Math.floor((now - new Date(iso).getTime()) / 3_600_000)
  const fmt = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  return hours < 1 ? fmt.format(0, 'hour') : hours < 24 ? fmt.format(-hours, 'hour') : fmt.format(-Math.floor(hours / 24), 'day')
}

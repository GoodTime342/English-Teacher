// Reads a CSV or JSON file of words into rows for POST /vocab/words/import. Pure, so it is tested on its own.
export const MAX_ROWS = 300 // the same as the most own words a learner can have
export const MAX_BYTES = 1_000_000
export const REQUIRED_COLUMNS = ['word', 'pos', 'level'] as const

export type Row = Record<string, unknown>
export type ParsedFile = { ok: true; rows: Row[]; missing: string[] } | { ok: false; error: 'empty' | 'format' | 'too_many'; count?: number }

/** Header names people actually use -> the column the API expects. */
const COLUMNS: Record<string, string> = {
  word: 'word', term: 'word',
  pos: 'pos', type: 'pos', 'part of speech': 'pos', partofspeech: 'pos',
  level: 'level', cefr: 'level',
  definition: 'definition', meaning: 'definition', def: 'definition',
  example: 'example', sentence: 'example', 'example sentence': 'example',
  image: 'image', picture: 'image', photo: 'image', 'image url': 'image', 'image link': 'image',
}

export function canonicalColumn(name: string): string | null {
  return COLUMNS[name.replace(/^﻿/, '').trim().toLowerCase().replace(/[\s_-]+/g, ' ')] ?? null
}

/** CSV with quotes ("a, b", "say ""hi"""), CRLF or LF, a BOM, and , ; or tab as the separator. Blank lines are dropped. */
export function parseCsv(text: string): string[][] {
  const s = text.replace(/^﻿/, '')
  const head = s.split(/\r?\n/, 1)[0] ?? ''
  const sep = [',', ';', '\t'].map((d) => [d, head.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0]
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  const endField = () => (row.push(field), (field = ''))
  const endRow = () => {
    endField()
    if (row.some((c) => c.trim() !== '')) rows.push(row)
    row = []
  }
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') {
        field += '"'
        i++
      } else if (c === '"') quoted = false
      else field += c
    } else if (c === '"' && field === '') quoted = true
    else if (c === sep) endField()
    else if (c === '\n') endRow()
    else if (c === '\r') continue
    else field += c
  }
  if (field !== '' || row.length) endRow()
  return rows
}

function fromTable(table: string[][]): ParsedFile {
  if (table.length < 2) return { ok: false, error: 'empty' }
  const header = table[0].map(canonicalColumn)
  const rows = table.slice(1).map((cells) => {
    const r: Row = {}
    header.forEach((h, i) => h && r[h] === undefined && (r[h] = (cells[i] ?? '').trim()))
    return r
  })
  return { ok: true, rows, missing: REQUIRED_COLUMNS.filter((c) => !header.includes(c)) }
}

function fromJson(text: string): ParsedFile {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { ok: false, error: 'format' }
  }
  const items = Array.isArray(data) ? data : Array.isArray((data as { words?: unknown })?.words) ? (data as { words: unknown[] }).words : null
  if (!items) return { ok: false, error: 'format' }
  const rows = items.map((it): Row => {
    if (typeof it === 'string') return { word: it }
    const r: Row = {}
    if (it && typeof it === 'object') for (const [k, v] of Object.entries(it)) { const c = canonicalColumn(k); if (c && r[c] === undefined) r[c] = v }
    return r
  })
  if (!rows.length) return { ok: false, error: 'empty' }
  return { ok: true, rows, missing: REQUIRED_COLUMNS.filter((c) => !rows.some((r) => r[c] !== undefined)) }
}

export function parseWordFile(name: string, text: string): ParsedFile {
  const json = /\.json$/i.test(name) || /^\s*[[{]/.test(text)
  const parsed = json ? fromJson(text) : fromTable(parseCsv(text))
  if (parsed.ok && parsed.rows.length > MAX_ROWS) return { ok: false, error: 'too_many', count: parsed.rows.length }
  return parsed
}

export const TEMPLATE_CSV = [
  'word,pos,level,definition,example',
  'serendipity,noun,C1,finding good things by chance,It was pure serendipity.',
  '"ice cream",noun,A1,"a cold, sweet food",I love ice cream.',
  'reluctant,adjective,B2,not willing to do something,She was reluctant to leave.',
  '',
].join('\n')

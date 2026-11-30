/** Several variables pasted at once, one NAME=value per line (the shape of an environment file). Pure, so it is tested (pasteVariables.test.ts).
 *
 *  Blank lines and lines starting with # are skipped; a leading `export ` is ignored; the name is capitalised; a value wrapped in matching
 *  quotes loses them (a value is otherwise kept as typed, including any # in it). When a name appears twice the last one wins.
 *  A line that cannot be used is reported by its number and the reason only: never by what it says, since it may be a key. */
export const NAME_RE = /^[A-Z][A-Z0-9_]{1,63}$/

export type PasteProblem = { line: number; reason: 'format' | 'name' | 'empty' }
export type Pasted = { entries: [string, string][]; problems: PasteProblem[] }

export function parseVariables(text: string): Pasted {
  const found = new Map<string, string>()
  const problems: PasteProblem[] = []
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim()
    if (line === '' || line.startsWith('#')) return
    const body = line.replace(/^export\s+/, '')
    const eq = body.indexOf('=')
    if (eq < 0) return void problems.push({ line: i + 1, reason: 'format' })
    const name = body.slice(0, eq).trim().toUpperCase()
    let value = body.slice(eq + 1).trim()
    if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value[value.length - 1] === value[0]) value = value.slice(1, -1).trim()
    if (!NAME_RE.test(name)) return void problems.push({ line: i + 1, reason: 'name' })
    if (value === '') return void problems.push({ line: i + 1, reason: 'empty' })
    found.set(name, value)
  })
  return { entries: [...found.entries()], problems }
}

/** The other way: entries as the RAW editor shows them, one NAME=value per line, so that parseVariables gives the same entries back.
 *  A value is quoted only when it would otherwise change on the way back (spaces at its ends, or wrapped in quotes itself). */
export function formatVariables(entries: [string, string][]): string {
  return entries.map(([name, value]) => `${name}=${needsQuotes(value) ? quote(value) : value}`).join('\n')
}

function needsQuotes(value: string): boolean {
  if (value !== value.trim()) return true
  return value.length >= 2 && (value[0] === '"' || value[0] === "'") && value[value.length - 1] === value[0]
}

function quote(value: string): string {
  return value.includes('"') ? `'${value}'` : `"${value}"`
}

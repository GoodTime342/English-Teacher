// How a model id is shown under a translated article, short, for whoever wants to know: "gemini-3.8-flash" as "3.8 Flash", and "anthropic/claude-haiku-5.5" as "Claude Haiku 5.5". Pure, so
// it is tested (modelName.test.ts).

/** A readable name for a model id; an id that looks like neither a Gemini nor a Claude one is shown as it is. */
export function modelName(id: string | null | undefined): string {
  const c = /^(?:anthropic\/)?claude-([a-z]+)-(\d+(?:\.\d+)?)$/i.exec((id ?? '').trim())
  if (c) return `Claude ${c[1].charAt(0).toUpperCase()}${c[1].slice(1)} ${c[2]}`
  const m = /^(?:google\/)?gemini-(\d+(?:\.\d+)?)-(.+)$/i.exec((id ?? '').trim())
  if (!m) return (id ?? '').trim()
  const kind = m[2].split('-').map((p) => (p.toLowerCase() === 'preview' ? '(preview)' : p.charAt(0).toUpperCase() + p.slice(1))).join('-').replace('-(preview)', ' (preview)')
  return `${m[1]} ${kind}`
}

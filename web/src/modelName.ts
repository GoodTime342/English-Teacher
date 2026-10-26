// How a Gemini model id is shown under a translated article, short, for whoever wants to know: "gemini-3.8-flash" as "3.8 Flash". Pure, so
// it is tested (modelName.test.ts).

/** A readable name for a model id; an id that does not look like a Gemini one is shown as it is. */
export function modelName(id: string | null | undefined): string {
  const m = /^gemini-(\d+(?:\.\d+)?)-(.+)$/i.exec((id ?? '').trim())
  if (!m) return (id ?? '').trim()
  const kind = m[2].split('-').map((p) => (p.toLowerCase() === 'preview' ? '(preview)' : p.charAt(0).toUpperCase() + p.slice(1))).join('-').replace('-(preview)', ' (preview)')
  return `${m[1]} ${kind}`
}

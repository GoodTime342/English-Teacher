import { useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import type { Backend } from '../backend'
import { useI18n, type Key } from '../i18n'
import type { ImportReport } from '../types'
import { cleanRow } from './wordForm'
import { MAX_BYTES, MAX_ROWS, TEMPLATE_CSV, parseWordFile, type Row } from './wordImport'

type Picked = { name: string; rows: Row[]; missing: string[]; problems: { row: number; word: string; reason: string }[] }
const SHOWN = 5

/** Add many words from a CSV or JSON file: pick a file, see what will happen, then import. */
export default function ImportWords({ backend, onAdded }: { backend: Backend; onAdded: () => void }) {
  const { t } = useI18n()
  const [picked, setPicked] = useState<Picked | null>(null)
  const [error, setError] = useState<Key | null>(null)
  const [errorArgs, setErrorArgs] = useState<Record<string, string | number>>({})
  const [report, setReport] = useState<ImportReport | null>(null)
  const [busy, setBusy] = useState(false)
  const [pasted, setPasted] = useState('')

  const fail = (key: Key, args: Record<string, string | number> = {}) => (setPicked(null), setError(key), setErrorArgs(args))

  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const choose = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = '' // so choosing the same file again (after fixing it) still fires
    return read(file)
  }
  const drop = (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    return read(e.dataTransfer.files?.[0])
  }

  async function read(file?: File) {
    setReport(null)
    setError(null)
    if (!file) return
    if (file.size > MAX_BYTES) return fail('imp.errSize')
    return readText(file.name, await file.text())
  }

  /** The words of a file or of a list pasted in: what will happen, before anything is added. */
  function readText(name: string, text: string) {
    setReport(null)
    setError(null)
    if (text.length > MAX_BYTES) return fail('imp.errSize')
    const parsed = parseWordFile(name, text)
    if (!parsed.ok) return fail(({ empty: 'imp.errEmpty', format: 'imp.errFormat', too_many: 'imp.errTooMany' } as const)[parsed.error], { max: MAX_ROWS, n: parsed.count ?? 0 })
    const problems = parsed.rows.flatMap((r, i) => {
      const c = cleanRow(r)
      return 'issue' in c ? [{ row: i + 1, word: String(r.word ?? '').slice(0, 40), reason: c.issue }] : []
    })
    setPicked({ name, rows: parsed.rows, missing: parsed.missing, problems })
  }

  async function run() {
    if (!picked) return
    setBusy(true)
    try {
      const r = await backend.importWords(picked.rows)
      setReport(r)
      setPicked(null)
      onAdded()
    } catch {
      fail('vocab.errGeneric')
    } finally {
      setBusy(false)
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([TEMPLATE_CSV], { type: 'text/csv' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: 'parlavo-words-template.csv' })
    a.click()
    URL.revokeObjectURL(url)
  }

  const why = (p: { row: number; word: string; reason: string }) => t('imp.row', { row: p.row, word: p.word, why: t(`reason.${p.reason}` as Key) })
  const list = (items: { row: number; word: string; reason: string }[]) => (
    <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: 'var(--color-neutral-400)' }}>
      {items.slice(0, SHOWN).map((p) => <li key={p.row}>{why(p)}</li>)}
      {items.length > SHOWN && <li>{t('imp.more', { n: items.length - SHOWN })}</li>}
    </ul>
  )
  const good = picked ? picked.rows.length - picked.problems.length : 0

  return (
    <div data-import style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ fontSize: 13, color: 'var(--color-neutral-400)' }}>{t('imp.intro')}</div>
      <div className="dropzone" data-import-drop data-over={over} role="button" tabIndex={0} aria-label={t('imp.drop')} onClick={() => input.current?.click()} onKeyDown={(e) => (e.code === 'Enter' || e.code === 'Space') && (e.preventDefault(), input.current?.click())} onDragOver={(e) => (e.preventDefault(), setOver(true))} onDragLeave={() => setOver(false)} onDrop={drop}>
        <i className="ph ph-upload-simple" style={{ fontSize: 28, color: 'var(--color-accent)' }} />
        <span style={{ fontSize: 14 }}>{t('imp.drop')}</span>
        <span className="btn btn-secondary" data-import-choose><i className="ph ph-file-csv" />{t('imp.choose')}</span>
        <input ref={input} data-import-file type="file" accept=".csv,.tsv,.txt,.json,text/csv,application/json" onChange={choose} style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }} tabIndex={-1} />
      </div>
      <div className="field">
        <label htmlFor="imp-paste" style={{ fontWeight: 600 }}>{t('imp.paste')}</label>
        <textarea id="imp-paste" data-import-paste className="input" rows={5} value={pasted} placeholder={TEMPLATE_CSV.trim()} spellCheck={false} onChange={(e) => setPasted(e.target.value)} style={{ borderRadius: 14, padding: 12, fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 12.5 }} />
        <div><button type="button" className="btn btn-secondary" data-import-read disabled={!pasted.trim()} onClick={() => readText(t('imp.pastedName'), pasted)}><i className="ph ph-list-checks" />{t('imp.read')}</button></div>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-ghost" data-import-template onClick={download}><i className="ph ph-download-simple" />{t('imp.template')}</button>
      </div>
      {error && <div role="alert" data-import-error style={{ fontSize: 13, color: 'var(--color-danger)' }}>{t(error, errorArgs)}</div>}
      {picked && (
        <div data-import-summary style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 14, fontWeight: 500 }}>{t('imp.found', { n: picked.rows.length, name: picked.name })}</div>
          {picked.missing.length > 0 ? (
            <div role="alert" style={{ fontSize: 13, color: 'var(--color-danger)' }}>{t('imp.missing', { cols: picked.missing.join(', ') })}</div>
          ) : (
            <>
              <div style={{ fontSize: 13, color: 'var(--color-accent-300)' }}>{t('imp.ready', { n: good })}</div>
              {picked.problems.length > 0 && (
                <>
                  <div style={{ fontSize: 13, color: 'var(--color-danger)' }}>{t('imp.problems', { n: picked.problems.length })}</div>
                  {list(picked.problems)}
                </>
              )}
            </>
          )}
          <div>
            <button className="btn btn-primary" data-import-go disabled={busy || picked.missing.length > 0 || good === 0} onClick={run}>
              <i className="ph ph-upload-simple" />{busy ? t('imp.busy') : t('imp.go', { n: good })}
            </button>
          </div>
        </div>
      )}
      {report && (
        <div data-import-result role="status" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ fontSize: 13, color: 'var(--color-accent-300)' }}>{t('imp.done', { added: report.added, existing: report.existing, skipped: report.skipped.length })}</div>
          {report.skipped.length > 0 && list(report.skipped)}
        </div>
      )}
    </div>
  )
}

import { useI18n } from '../i18n'
import { PAGE_SIZES, pageButtons, pageCount, pageRange } from './pageMath'

/** The controls under a long list: where you are ("21–40 of 43"), previous and next, the page numbers, and how many to show on a page. */
export default function Pagination({ page, total, size, onPage, onSize }: { page: number; total: number; size: number; onPage: (page: number) => void; onSize: (size: number) => void }) {
  const { t } = useI18n()
  const pages = pageCount(total, size)
  const { from, to } = pageRange(page, total, size)
  if (total <= PAGE_SIZES[0] && size === PAGE_SIZES[0]) return null // one short page: nothing to turn
  const step: React.CSSProperties = { padding: '4px 10px', minWidth: 34, justifyContent: 'center' }
  return (
    <nav data-pagination aria-label={t('pg.label')} style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', justifyContent: 'space-between' }}>
      <span className="card-meta" data-pg-range>{t('pg.range', { from, to, total })}</span>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-ghost" data-pg-prev disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label={t('pg.prev')} style={step}><i className="ph ph-caret-left" /></button>
        {pageButtons(page, pages).map((n, i) => n === '…'
          ? <span key={`gap${i}`} aria-hidden style={{ padding: '0 4px', color: 'var(--color-neutral-400)' }}>…</span>
          : <button key={n} type="button" className={`btn ${n === page ? 'btn-secondary' : 'btn-ghost'}`} data-pg-page={n} aria-current={n === page ? 'page' : undefined} onClick={() => onPage(n)} style={step}>{n}</button>)}
        <button type="button" className="btn btn-ghost" data-pg-next disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label={t('pg.next')} style={step}><i className="ph ph-caret-right" /></button>
      </div>
      <select className="input" data-pg-size value={size} aria-label={t('pg.perPageLabel')} onChange={(e) => onSize(Number(e.target.value))} style={{ width: 'auto', minHeight: 34, padding: '2px 36px 2px 12px', fontSize: 13 }}>
        {PAGE_SIZES.map((n) => <option key={n} value={n}>{t('pg.perPage', { n })}</option>)}
      </select>
    </nav>
  )
}

import { useState } from 'react'
import { SOURCES } from './credits'
import { useI18n, type Key } from './i18n'

const link = { color: 'var(--color-accent)' }

/** Everything the app's content is made from, with who made it and under what licence: one place, in Settings. Folded away until the
 *  learner opens it: it is long and rarely wanted. */
export default function SourcesCredits() {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  return (
    <div className="card elev-sm" data-sources data-open={open} style={{ padding: 16, gap: 10 }}>
      <button type="button" data-sources-toggle aria-expanded={open} aria-controls="sources-list" onClick={() => setOpen((o) => !o)} style={{ display: 'flex', alignItems: 'center', gap: 12, background: 'none', border: 0, padding: 0, cursor: 'pointer', color: 'inherit', fontFamily: 'var(--font-body)', textAlign: 'left', width: '100%' }}>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: 15, fontWeight: 500 }}>{t('src.title')}</span>
          <span className="card-meta" style={{ display: 'block', lineHeight: 1.45 }}>{open ? t('src.intro') : t('src.count', { n: SOURCES.length })}</span>
        </span>
        <i className={`ph ${open ? 'ph-caret-up' : 'ph-caret-down'}`} aria-hidden style={{ fontSize: 18 }} />
      </button>
      {open && <div id="sources-list" style={{ display: 'flex', flexDirection: 'column' }}>
        {SOURCES.map((s) => (
          <div key={s.id} data-source={s.id} style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '10px 0', borderTop: '1px solid var(--color-divider)' }}>
            <div className="card-meta" style={{ fontWeight: 600 }}>{t(s.use as Key)}</div>
            <div style={{ fontSize: 13, lineHeight: 1.45 }}>
              <a href={s.url} target="_blank" rel="noopener noreferrer" style={link}>{s.name}</a>
              {s.by ? `, ${s.by}` : ''} · {s.licenceUrl ? <a href={s.licenceUrl} target="_blank" rel="noopener noreferrer" style={link}>{s.licence}</a> : s.licence}
            </div>
          </div>
        ))}
      </div>}
    </div>
  )
}

import { SOURCES } from './credits'
import { useI18n, type Key } from './i18n'

const link = { color: 'var(--color-accent)' }

/** Everything the app's content is made from, with who made it and under what licence: one place, in Settings. */
export default function SourcesCredits() {
  const { t } = useI18n()
  return (
    <div className="card elev-sm" data-sources style={{ padding: 16, gap: 10 }}>
      <div>
        <div style={{ fontSize: 15, fontWeight: 500 }}>{t('src.title')}</div>
        <div className="card-meta" style={{ lineHeight: 1.45 }}>{t('src.intro')}</div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {SOURCES.map((s) => (
          <div key={s.id} data-source={s.id} style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '10px 0', borderTop: '1px solid var(--color-divider)' }}>
            <div className="card-meta" style={{ fontWeight: 600 }}>{t(s.use as Key)}</div>
            <div style={{ fontSize: 13, lineHeight: 1.45 }}>
              <a href={s.url} target="_blank" rel="noopener noreferrer" style={link}>{s.name}</a>
              {s.by ? `, ${s.by}` : ''} · {s.licenceUrl ? <a href={s.licenceUrl} target="_blank" rel="noopener noreferrer" style={link}>{s.licence}</a> : s.licence}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

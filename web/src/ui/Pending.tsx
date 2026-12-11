import type { ReactNode } from 'react'
import { useI18n } from '../i18n'

export function Loading() {
  const { t } = useI18n()
  return <p className="page-loading" role="status"><i className="ph ph-circle-notch" aria-hidden />{t('common.loading')}</p>
}

export function Pending({ error, reload }: { error: string; reload: () => void }): ReactNode {
  const { t } = useI18n()
  return error ? (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'flex-start' }}>
      <p style={{ color: 'var(--color-danger)', margin: 0 }}>{t('common.couldNotLoad', { msg: error })}</p>
      <button className="btn btn-secondary" onClick={reload}>{t('common.tryAgain')}</button>
    </div>
  ) : <Loading />
}

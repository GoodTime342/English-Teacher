import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useI18n } from './i18n'

/** Load async data once (and again on reload). */
export function useLoad<T>(fn: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState('')
  const [n, setN] = useState(0)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(fn, [n])
  useEffect(() => {
    let live = true
    setError('')
    run().then(
      (d) => live && setData(d),
      (e) => live && setError(String(e.message ?? e)),
    )
    return () => {
      live = false
    }
  }, [run])
  return { data, setData, error, reload: () => setN((x) => x + 1) }
}

export function Pending({ error, reload }: { error: string; reload: () => void }): ReactNode {
  const { t } = useI18n()
  return error ? (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'flex-start' }}>
      <p style={{ color: 'var(--color-danger)', margin: 0 }}>{t('common.couldNotLoad', { msg: error })}</p>
      <button className="btn btn-secondary" onClick={reload}>{t('common.tryAgain')}</button>
    </div>
  ) : (
    <p style={{ color: 'var(--color-neutral-400)' }}>{t('common.loading')}</p>
  )
}

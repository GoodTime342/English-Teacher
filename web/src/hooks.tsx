import { useCallback, useLayoutEffect, useState, type ReactNode } from 'react'
import type { Cached } from './readCache'
import { useI18n } from './i18n'

/** Load async data once (and again on reload). */
export function useLoad<T>(fn: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState('')
  const [n, setN] = useState(0)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(fn, [n])
  // A layout effect, so that an answer kept from before (see readCache.ts) is on screen in the first paint, with no "loading" in between. The
  // new answer replaces it when it arrives; if that fails the old one stays (the page worked a moment ago).
  useLayoutEffect(() => {
    let live = true
    setError('')
    const p = run() as Cached<T>
    const had = !!p.hasCached
    if (had) setData(p.cached as T)
    p.then(
      (d) => live && setData(d),
      (e) => live && !had && setError(String(e.message ?? e)),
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

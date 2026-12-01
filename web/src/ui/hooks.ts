import { useCallback, useLayoutEffect, useState } from 'react'
import type { Cached } from './readCache'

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

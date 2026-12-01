import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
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

/** A ref that always holds the latest `value` (a callback from the parent, say), for listeners and timers set up once. It is updated
 *  after each render, before any effect runs, never during the render itself. */
export function useLatest<T>(value: T) {
  const ref = useRef(value)
  useLayoutEffect(() => {
    ref.current = value
  })
  return ref
}

/** The time now (ms), taken when the component first shows and again every `everyMs` (a minute by default), so "5 min ago" moves on
 *  without reading the clock during a render. */
export function useNow(everyMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), everyMs)
    return () => window.clearInterval(timer)
  }, [everyMs])
  return now
}

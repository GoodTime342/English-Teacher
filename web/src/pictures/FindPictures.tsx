import { useCallback, useEffect, useRef, useState } from 'react'
import type { Backend } from '../backend'
import { VOCAB_CHANGED } from '../backend'
import { useI18n } from '../i18n'
import type { FindPicturesStatus } from '../types'

/** The "find pictures for my words" button: runs the picture finder on the server for the words on your list that have none (up to
 *  20 at a time, a minute or two), and shows how far it has got. */
export default function FindPictures({ backend }: { backend: Backend }) {
  const { t } = useI18n()
  const [s, setS] = useState<FindPicturesStatus | null>(null)
  const [error, setError] = useState('')
  const was = useRef(false)

  const load = useCallback(() => backend.findPicturesStatus().then(setS, () => undefined), [backend])
  useEffect(() => { load() }, [load])
  useEffect(() => {
    if (!s?.running) return
    const every = window.setInterval(load, 2000)
    return () => window.clearInterval(every)
  }, [s?.running, load])
  useEffect(() => {
    // a run has just ended: the lists, the bell and the cards pick up the new pictures
    if (was.current && s && !s.running) window.dispatchEvent(new Event(VOCAB_CHANGED))
    was.current = !!s?.running
  }, [s?.running, s])

  async function start() {
    setError('')
    try {
      setS(await backend.findPictures())
    } catch (e) {
      const m = String((e as Error).message)
      setError(t(m.includes('busy') ? 'fp.busy' : m.includes('nothing_to_find') ? 'fp.nothing' : 'fp.error'))
      load()
    }
  }

  if (!s) return null
  const finished = !s.running && s.finished_at
  const message = s.running
    ? t('fp.running', { done: s.done, total: s.total, found: s.found })
    : !s.available
      ? t('fp.off')
      : s.busy
        ? t('fp.busy')
        : finished
          ? t(s.stopped === 'quota' ? 'fp.quota' : s.stopped === 'error' ? 'fp.error' : 'fp.done', { found: s.found, total: s.total })
          : s.waiting > 0
            ? t('fp.waiting', { n: s.waiting })
            : t('fp.nothing')
  return (
    <div data-find-pictures={s.running ? 'running' : 'idle'} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
      <button type="button" className="btn btn-secondary" data-find-pictures-btn disabled={!s.available || s.running || s.busy || s.waiting === 0} onClick={start}>
        <i className={`ph ${s.running ? 'ph-spinner' : 'ph-image'}`} />{t('fp.button')}
      </button>
      <span role="status" data-find-pictures-msg className="card-meta">{error || message}</span>
      {s.running && s.total > 0 && (
        <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={s.total} aria-valuenow={s.done} style={{ flexBasis: '100%', height: 5, borderRadius: 3, background: 'var(--color-neutral-800)', overflow: 'hidden' }}>
          <div style={{ width: `${Math.min(100, (s.done / s.total) * 100)}%`, height: '100%', background: 'var(--color-accent)', transition: 'width .4s' }} />
        </div>
      )}
    </div>
  )
}

import { useCallback, useEffect, useRef, useState } from 'react'
import type { Backend } from '../backend'
import { VOCAB_CHANGED } from '../backend'
import { useI18n } from '../i18n'
import type { FindPicturesStatus } from '../types'

/** A small pill in the top bar while the server looks for pictures for the words you added ("Pictures 7/20"), so the run can be seen
 *  without opening anything; when it ends it says how many were found for a few seconds and the word lists reload. Tap it to see the words. */
export default function PictureRunChip({ backend, onOpen }: { backend: Backend; onOpen: () => void }) {
  const { t } = useI18n()
  const [s, setS] = useState<FindPicturesStatus | null>(null)
  const [doneShown, setDoneShown] = useState(false)
  const was = useRef(false)

  const load = useCallback(() => backend.findPicturesStatus().then(setS, () => undefined), [backend])
  useEffect(() => {
    load()
    window.addEventListener(VOCAB_CHANGED, load) // words were added: a run may have started on the server
    return () => window.removeEventListener(VOCAB_CHANGED, load)
  }, [load])
  useEffect(() => {
    if (!s?.running) return
    const every = window.setInterval(load, 2000)
    return () => window.clearInterval(every)
  }, [s?.running, load])
  useEffect(() => {
    if (was.current && s && !s.running) {
      window.dispatchEvent(new Event(VOCAB_CHANGED)) // the lists, the bell and the cards pick up the new pictures
      setDoneShown(true)
      window.setTimeout(() => setDoneShown(false), 8000) // not cleared by the next render: the reload above brings one
      was.current = false
      return
    }
    was.current = !!s?.running
  }, [s])

  if (!s || !(s.running || doneShown)) return null
  const text = s.running ? t('fp.chipRunning', { done: s.done, total: s.total, found: s.found }) : t('fp.chipDone', { found: s.found, total: s.total })
  return (
    <button type="button" className="topbar-btn" data-picture-chip={s.running ? 'running' : 'done'} aria-live="polite" title={text} onClick={onOpen}>
      <i className={`ph ${s.running ? 'ph-image-square' : 'ph-check-circle'}`} />
      <span>{text}</span>
    </button>
  )
}

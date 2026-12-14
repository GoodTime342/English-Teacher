import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import { useLatest } from './hooks'
import { useI18n } from '../i18n'

const open: symbol[] = [] // the pop-ups showing, the last one on top: Escape closes only that one
let pageOverflow = ''

/** A pop-up over the page: closes with Escape, the close button or a click on the dim area; keeps the page from scrolling behind. */
export default function Modal({ title, onClose, children, width = 560, className, initialFocus }: { title: string; onClose: () => void; children: ReactNode; width?: number; className?: string; initialFocus?: RefObject<HTMLElement | null> }) {
  const { t } = useI18n()
  const close = useRef<HTMLButtonElement>(null)
  const latest = useLatest(onClose)
  useLayoutEffect(() => {
    const me = Symbol()
    open.push(me)
    if (open.length === 1) {
      pageOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'
    }
    const onKey = (ev: KeyboardEvent) => ev.code === 'Escape' && open[open.length - 1] === me && latest.current()
    window.addEventListener('keydown', onKey)
    const focusTarget = initialFocus?.current ?? close.current
    focusTarget?.focus({ preventScroll: true })
    return () => {
      open.splice(open.indexOf(me), 1)
      window.removeEventListener('keydown', onKey)
      if (open.length === 0) document.body.style.overflow = pageOverflow
    }
  }, [initialFocus, latest])
  return (
    <div className="modal-scrim" data-modal onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`card elev-md modal-box${className ? ` ${className}` : ''}`} role="dialog" aria-modal="true" aria-label={title} style={{ maxWidth: width }}>
        <div className="modal-head">
          <div>{title}</div>
          <button ref={close} type="button" className="btn btn-ghost" data-modal-close aria-label={t('common.close')} onClick={onClose}><i className="ph ph-x" /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

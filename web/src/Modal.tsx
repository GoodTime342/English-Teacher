import { useEffect, useRef, type ReactNode } from 'react'
import { useI18n } from './i18n'

/** A pop-up over the page: closes with Escape, the close button or a click on the dim area; keeps the page from scrolling behind. */
export default function Modal({ title, onClose, children, width = 560 }: { title: string; onClose: () => void; children: ReactNode; width?: number }) {
  const { t } = useI18n()
  const close = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => ev.code === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    const was = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    close.current?.focus()
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = was
    }
  }, [onClose])
  return (
    <div className="modal-scrim" data-modal onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="card elev-md modal-box" role="dialog" aria-modal="true" aria-label={title} style={{ maxWidth: width }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div style={{ fontSize: 16, fontWeight: 500 }}>{title}</div>
          <button ref={close} type="button" className="btn btn-ghost" data-modal-close aria-label={t('common.close')} onClick={onClose}><i className="ph ph-x" /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

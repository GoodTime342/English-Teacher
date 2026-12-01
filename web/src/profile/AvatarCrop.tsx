import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n'
import { CENTRED, MAX_ZOOM, cropSquare, panCrop, zoomCrop, type Crop } from '../pictures/image'
import Modal from '../ui/Modal'

const VIEW = 260 // the round window, in px

/** Place a new profile picture before it is saved: drag it to move, zoom with the slider, the buttons or the mouse wheel. What is
 *  inside the circle is what becomes the picture. */
export default function AvatarCrop({ file, busy, onCancel, onSave }: { file: File; busy: boolean; onCancel: () => void; onSave: (crop: Crop) => void }) {
  const { t } = useI18n()
  const [url, setUrl] = useState('')
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const [crop, setCrop] = useState<Crop>(CENTRED)
  const [failed, setFailed] = useState(false)
  const [grabbing, setGrabbing] = useState(false)
  const drag = useRef<{ x: number; y: number } | null>(null)
  const view = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const u = URL.createObjectURL(file)
    // eslint-disable-next-line react/set-state-in-effect -- the object URL is made here and freed in the cleanup, so it never leaks
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [file])

  const zoomTo = (z: number) => size && setCrop((c) => zoomCrop(size.w, size.h, c, z))
  // the wheel zooms: a listener of its own, as React's wheel handler cannot stop the page from scrolling
  useEffect(() => {
    const el = view.current
    if (!el || !size) return
    const wheel = (ev: WheelEvent) => { ev.preventDefault(); setCrop((c) => zoomCrop(size.w, size.h, c, c.zoom * (ev.deltaY < 0 ? 1.1 : 1 / 1.1))) }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [size])

  const cut = size ? cropSquare(size.w, size.h, crop) : null
  const k = cut ? VIEW / cut.side : 1
  const step = (dx: number, dy: number) => size && setCrop((c) => panCrop(size.w, size.h, c, dx, dy, VIEW))
  const moved = crop.zoom !== 1 || crop.x !== 0.5 || crop.y !== 0.5

  return (
    <Modal title={t('crop.title')} onClose={onCancel} width={400}>
      <div data-avatar-crop style={{ display: 'flex', flexDirection: 'column', gap: 16, alignItems: 'center' }}>
        <div
          ref={view}
          data-crop-view
          role="group"
          tabIndex={0}
          aria-label={t('crop.hint')}
          onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY }; setGrabbing(true); e.currentTarget.setPointerCapture(e.pointerId) }}
          onPointerMove={(e) => { if (!drag.current) return; step(e.clientX - drag.current.x, e.clientY - drag.current.y); drag.current = { x: e.clientX, y: e.clientY } }}
          onPointerUp={() => (drag.current = null, setGrabbing(false))}
          onPointerCancel={() => (drag.current = null, setGrabbing(false))}
          onKeyDown={(e) => {
            const d = 12
            if (e.code === 'ArrowLeft') step(d, 0)
            else if (e.code === 'ArrowRight') step(-d, 0)
            else if (e.code === 'ArrowUp') step(0, d)
            else if (e.code === 'ArrowDown') step(0, -d)
            else if (e.code === 'Equal' || e.code === 'NumpadAdd') zoomTo(crop.zoom + 0.25)
            else if (e.code === 'Minus' || e.code === 'NumpadSubtract') zoomTo(crop.zoom - 0.25)
            else return
            e.preventDefault()
          }}
          style={{ position: 'relative', width: VIEW, height: VIEW, borderRadius: '50%', overflow: 'hidden', background: '#fff', touchAction: 'none', cursor: grabbing ? 'grabbing' : 'grab', boxShadow: '0 0 0 3px var(--color-accent)', userSelect: 'none' }}
        >
          {url && !failed && (
            <img
              data-crop-image
              src={url}
              alt=""
              draggable={false}
              onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
              onError={() => setFailed(true)}
              style={{ position: 'absolute', maxWidth: 'none', pointerEvents: 'none', ...(size && cut ? { width: size.w * k, height: size.h * k, left: -cut.sx * k, top: -cut.sy * k } : { visibility: 'hidden' }) }}
            />
          )}
        </div>
        {failed ? (
          <div role="alert" style={{ color: 'var(--color-danger)', fontSize: 13 }}>{t('crop.unreadable')}</div>
        ) : (
          <>
            <div className="card-meta" style={{ textAlign: 'center' }}>{t('crop.hint')}</div>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', width: '100%' }}>
              <button type="button" className="btn btn-ghost" data-crop-out aria-label={t('crop.zoomOut')} disabled={!size || crop.zoom <= 1} onClick={() => zoomTo(crop.zoom - 0.25)}><i className="ph ph-minus" /></button>
              <input type="range" data-crop-zoom aria-label={t('crop.zoom')} min={1} max={MAX_ZOOM} step={0.01} value={crop.zoom} disabled={!size} onChange={(e) => zoomTo(Number(e.target.value))} style={{ flex: 1, accentColor: 'var(--color-accent)' }} />
              <button type="button" className="btn btn-ghost" data-crop-in aria-label={t('crop.zoomIn')} disabled={!size || crop.zoom >= MAX_ZOOM} onClick={() => zoomTo(crop.zoom + 0.25)}><i className="ph ph-plus" /></button>
            </div>
          </>
        )}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', width: '100%' }}>
          <button type="button" className="btn btn-ghost" data-crop-reset disabled={!size || !moved} onClick={() => setCrop(CENTRED)}>{t('crop.reset')}</button>
          <button type="button" className="btn btn-secondary" data-crop-cancel onClick={onCancel}>{t('crop.cancel')}</button>
          <button type="button" className="btn btn-primary" data-crop-save disabled={!size || busy || failed} onClick={() => onSave(crop)}>{t('crop.save')}</button>
        </div>
      </div>
    </Modal>
  )
}

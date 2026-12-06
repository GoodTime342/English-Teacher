import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useI18n } from '../i18n'

type Box = { x: number; y: number; w: number; h: number } // in the picture's own pixels

const norm = (b: Box): Box => ({ x: Math.min(b.x, b.x + b.w), y: Math.min(b.y, b.y + b.h), w: Math.abs(b.w), h: Math.abs(b.h) })
const MIN = 12 // a box smaller than this (in picture pixels) is a slip of the finger

/** The screenshot editor: drag to choose the part to send (Crop), or to draw red boxes round what is wrong (Mark). "Use" gives back the
 *  picture with the marks, cut to the chosen part (the whole screen when nothing is chosen). Works with a mouse, a pen or a finger. */
export default function ScreenGrab({ shot, onDone, onCancel }: { shot: HTMLCanvasElement; onDone: (file: File) => void; onCancel: () => void }) {
  const { t } = useI18n()
  const [mode, setMode] = useState<'crop' | 'mark'>('crop')
  const [crop, setCrop] = useState<Box | null>(null)
  const [marks, setMarks] = useState<Box[]>([])
  const [drag, setDrag] = useState<Box | null>(null)
  const view = useRef<HTMLCanvasElement>(null)

  // the picture, the red marks, and outside the chosen part a dark veil
  useEffect(() => {
    const c = view.current
    if (!c) return
    c.width = shot.width
    c.height = shot.height
    const g = c.getContext('2d')!
    g.drawImage(shot, 0, 0)
    const lw = Math.max(3, Math.round(shot.width / 300))
    g.lineWidth = lw
    g.strokeStyle = '#e5322d'
    for (const m of [...marks, ...(mode === 'mark' && drag ? [norm(drag)] : [])]) g.strokeRect(m.x, m.y, m.w, m.h)
    const area = mode === 'crop' && drag ? norm(drag) : crop
    if (area) {
      g.fillStyle = 'rgba(0,0,0,.5)'
      g.beginPath()
      g.rect(0, 0, c.width, c.height)
      g.rect(area.x, area.y + area.h, area.w, -area.h) // the hole, drawn the other way round
      g.fill('evenodd')
      g.setLineDash([lw * 3, lw * 2])
      g.strokeStyle = '#fff'
      g.strokeRect(area.x, area.y, area.w, area.h)
      g.setLineDash([])
    }
  }, [shot, marks, crop, drag, mode])

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onCancel()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onCancel])

  const at = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * shot.width, y: ((e.clientY - r.top) / r.height) * shot.height }
  }
  const down = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = at(e)
    setDrag({ x: p.x, y: p.y, w: 0, h: 0 })
  }
  const move = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drag) return
    const p = at(e)
    setDrag({ ...drag, w: p.x - drag.x, h: p.y - drag.y })
  }
  const up = () => {
    if (!drag) return
    const b = norm(drag)
    setDrag(null)
    if (b.w < MIN || b.h < MIN) return
    if (mode === 'crop') setCrop(b)
    else setMarks((m) => [...m, b])
  }

  function use() {
    const area = crop ?? { x: 0, y: 0, w: shot.width, h: shot.height }
    const out = document.createElement('canvas')
    out.width = Math.round(area.w)
    out.height = Math.round(area.h)
    const g = out.getContext('2d')!
    g.drawImage(shot, area.x, area.y, area.w, area.h, 0, 0, area.w, area.h)
    g.lineWidth = Math.max(3, Math.round(shot.width / 300))
    g.strokeStyle = '#e5322d'
    for (const m of marks) g.strokeRect(m.x - area.x, m.y - area.y, m.w, m.h)
    out.toBlob((b) => b && onDone(new File([b], 'screenshot.png', { type: 'image/png' })), 'image/png')
  }

  return (
    <div className="grab" role="dialog" aria-modal="true" aria-label={t('fb.grabTitle')} data-screen-grab data-no-shot>
      <div className="grab-bar">
        <div className="seg" role="group" aria-label={t('fb.grabTool')}>
          <button type="button" className="seg-opt" aria-pressed={mode === 'crop'} data-grab-mode="crop" onClick={() => setMode('crop')}><i className="ph ph-crop" />{t('fb.grabCrop')}</button>
          <button type="button" className="seg-opt" aria-pressed={mode === 'mark'} data-grab-mode="mark" onClick={() => setMode('mark')}><i className="ph ph-rectangle" />{t('fb.grabMark')}</button>
        </div>
        <span className="grab-hint">{t(mode === 'crop' ? 'fb.grabCropHint' : 'fb.grabMarkHint')}</span>
        {(crop || marks.length > 0) && <button type="button" className="btn btn-ghost btn-sm" data-grab-reset onClick={() => (setCrop(null), setMarks([]))}><i className="ph ph-arrow-counter-clockwise" />{t('fb.grabReset')}</button>}
        <button type="button" className="btn btn-secondary btn-sm" data-grab-cancel onClick={onCancel}>{t('fb.grabCancel')}</button>
        <button type="button" className="btn btn-primary btn-sm" data-grab-use onClick={use}><i className="ph ph-check" />{t(crop ? 'fb.grabUsePart' : 'fb.grabUseAll')}</button>
      </div>
      <div className="grab-stage">
        <canvas ref={view} className={`grab-canvas grab-${mode}`} data-grab-canvas onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrag(null)} />
      </div>
    </div>
  )
}

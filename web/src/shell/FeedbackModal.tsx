import { useEffect, useMemo, useRef, useState, type ClipboardEvent } from 'react'
import type { Backend } from '../backend'
import { useI18n, type Key } from '../i18n'
import Req, { RequiredNote } from '../ui/Req'
import { imageProblem, resizeScreenshot } from '../pictures/image'
import { IMAGE_ERRORS } from '../pictures/imageErrors'
import Modal from '../ui/Modal'
import ScreenGrab from './ScreenGrab'
import { canGrabOther, grabOther, grabScreen } from './grabScreen'
import Segmented from '../ui/Segmented'
import { VERSION } from '../version'
import type { FeedbackCategory } from '../types'

const MAX_IMAGES = 3
const MAX_CHARS = 2000

/** The flag button's form: what kind of note it is, the note, and up to three screenshots (picked, or pasted from the clipboard). Sent with the
 *  address of the page and the app version, so the team knows where it was. */
export default function FeedbackModal({ backend, onClose }: { backend: Backend; onClose: () => void }) {
  const { t } = useI18n()
  const [category, setCategory] = useState<FeedbackCategory>('bug')
  const [message, setMessage] = useState('')
  const [shots, setShots] = useState<Blob[]>([])
  const [error, setError] = useState<Key | null>(null)
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [grab, setGrab] = useState<'busy' | HTMLCanvasElement | null>(null) // taking a picture of the screen, then cropping it
  const file = useRef<HTMLInputElement>(null)
  const previews = useMemo(() => shots.map((s) => URL.createObjectURL(s)), [shots])
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews])

  async function add(files: File[]) {
    setError(null)
    const room = MAX_IMAGES - shots.length
    if (files.length > room) setError('fb.errTooMany')
    try {
      const made: Blob[] = []
      for (const f of files.slice(0, Math.max(0, room))) made.push(await resizeScreenshot(f))
      setShots((s) => [...s, ...made])
    } catch (err) {
      setError(IMAGE_ERRORS[imageProblem(err)])
    }
  }
  const onPaste = (e: ClipboardEvent) => {
    const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'))
    if (files.length) {
      e.preventDefault()
      void add(files)
    }
  }

  /** Hide this window, let the page settle, draw it, and open the crop editor; the window comes back after. */
  async function capture() {
    setError(null)
    setGrab('busy')
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    try {
      setGrab(await grabScreen())
    } catch {
      setGrab(null)
      setError('fb.grabFailed')
    }
  }

  /** Another tab or window: the browser's share box picks it, then the same crop editor. */
  async function captureOther() {
    setError(null)
    try {
      const shot = await grabOther()
      if (shot) setGrab(shot)
    } catch {
      setError('fb.grabFailed')
    }
  }

  async function send() {
    setBusy(true)
    setError(null)
    try {
      await backend.sendFeedback({ category, message: message.trim(), images: shots, page: window.location.pathname, version: VERSION })
      setSent(true)
    } catch (err) {
      const m = String((err as Error).message)
      setError(m.includes('rate_limited') ? 'fb.errRate' : IMAGE_ERRORS[imageProblem(err)] === 'vocab.errImage' ? 'fb.errSend' : IMAGE_ERRORS[imageProblem(err)])
    } finally {
      setBusy(false)
    }
  }

  const ready = message.trim().length >= 3 && !busy
  if (grab === 'busy') return null
  if (grab) return <ScreenGrab shot={grab} onCancel={() => setGrab(null)} onDone={(f) => (setGrab(null), void add([f]))} />
  return (
    <Modal title={t('fb.title')} onClose={onClose} width={520}>
      {sent ? (
        <div data-feedback-sent style={{ display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'flex-start' }}>
          <div style={{ fontSize: 15 }}><i className="ph ph-check-circle" style={{ color: 'var(--color-accent)', marginRight: 6 }} />{t('fb.thanks')}</div>
          <button type="button" className="btn btn-secondary" onClick={onClose}>{t('fb.close')}</button>
        </div>
      ) : (
        <div data-feedback-form style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Segmented label={t('fb.kind')} value={category} onChange={setCategory} options={[{ value: 'bug', label: t('fb.bug') }, { value: 'idea', label: t('fb.idea') }, { value: 'other', label: t('fb.other') }]} />
          <label htmlFor="fb-text" style={{ fontSize: 13, fontWeight: 600 }}>{t('fb.message')}<Req /></label>
          <textarea id="fb-text" aria-required="true" data-feedback-text value={message} maxLength={MAX_CHARS} rows={5} placeholder={t('fb.placeholder')} onChange={(e) => setMessage(e.target.value)} onPaste={onPaste} style={{ resize: 'vertical', padding: 10, borderRadius: 12, border: '1px solid var(--color-divider)', background: 'var(--color-surface)', color: 'var(--color-text)', font: 'inherit', fontSize: 14 }} />
          <div className="card-meta" style={{ alignSelf: 'flex-end' }}>{message.length}/{MAX_CHARS}</div>
          {previews.length > 0 && <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            {previews.map((u, i) => (
              <div key={u} data-feedback-shot style={{ position: 'relative' }}>
                <img src={u} alt={t('fb.shot', { n: i + 1 })} style={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 10, border: '1px solid var(--color-divider)' }} />
                <button type="button" aria-label={t('fb.remove')} onClick={() => setShots((s) => s.filter((_, j) => j !== i))} style={{ position: 'absolute', top: -6, right: -6, width: 22, height: 22, borderRadius: 11, border: '1px solid var(--color-divider)', background: 'var(--color-surface)', cursor: 'pointer', color: 'var(--color-text)' }}><i className="ph ph-x" style={{ fontSize: 12 }} /></button>
              </div>
            ))}
          </div>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {shots.length < MAX_IMAGES && <button type="button" className="btn btn-secondary" data-feedback-capture onClick={capture}><i className="ph ph-crop" />{t('fb.capture')}</button>}
            {shots.length < MAX_IMAGES && canGrabOther() && <button type="button" className="btn btn-secondary" data-feedback-capture-other onClick={captureOther}><i className="ph ph-browsers" />{t('fb.captureOther')}</button>}
            {shots.length < MAX_IMAGES && <button type="button" className="btn btn-ghost" data-feedback-attach onClick={() => file.current?.click()}><i className="ph ph-upload-simple" />{t('fb.attach')}</button>}
            <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(e) => (void add([...(e.target.files ?? [])]), (e.target.value = ''))} />
          </div>
          <div className="card-meta">{t('fb.hint', { n: MAX_IMAGES })}</div>
          <RequiredNote />
          {error && <div role="alert" data-feedback-error style={{ color: 'var(--color-danger)', fontSize: 13 }}>{t(error)}</div>}
          <button type="button" className="btn btn-primary" data-feedback-send disabled={!ready} onClick={send} style={{ alignSelf: 'flex-start' }}><i className="ph ph-paper-plane-tilt" />{t(busy ? 'fb.sending' : 'fb.send')}</button>
        </div>
      )}
    </Modal>
  )
}

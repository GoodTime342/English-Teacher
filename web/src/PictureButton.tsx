import type { ChangeEvent, ReactNode } from 'react'
import { IMAGE_ACCEPT } from './image'

/** A button that opens the file picker for one picture. The input is hidden but stays reachable by keyboard and tests. */
export default function PictureButton({ children, onFile, busy, ariaLabel }: { children: ReactNode; onFile: (file: File) => void; busy?: boolean; ariaLabel?: string }) {
  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = '' // choosing the same picture again must still fire
    if (file) onFile(file)
  }
  return (
    <label className="btn btn-secondary" aria-disabled={busy || undefined} style={{ cursor: busy ? 'default' : 'pointer', position: 'relative', opacity: busy ? 0.5 : 1 }}>
      {children}
      <input data-picture-input type="file" accept={IMAGE_ACCEPT} aria-label={ariaLabel} disabled={busy} onChange={pick} style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }} />
    </label>
  )
}

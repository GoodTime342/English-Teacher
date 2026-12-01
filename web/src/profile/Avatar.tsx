import { useEffect, useState } from 'react'
import { isFrame } from './mascots'
import type { User } from '../types'

/** The learner's profile picture, or their initials when there is none (or it will not load), inside the frame they chose (if any).
 *  The frame sits inside `size`, so the layout does not change when one is picked. */
export default function Avatar({ user, size = 36, frame }: { user: Pick<User, 'name' | 'avatar'>; size?: number; frame?: string }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [user.avatar])
  const ring = isFrame(frame) ? Math.max(2, Math.round(size / 11)) : 0
  const inner = size - ring * 2
  const box = { width: inner, height: inner, fontSize: Math.max(11, Math.round(inner * 0.4)) }
  const picture =
    user.avatar && !failed ? (
      <img data-avatar className="avatar" src={user.avatar} alt="" width={inner} height={inner} referrerPolicy="no-referrer" onError={() => setFailed(true)} style={{ ...box, objectFit: 'cover' }} />
    ) : (
      <div data-avatar-initials className="avatar" style={box}>{(user.name || '?').trim().slice(0, 2).toUpperCase()}</div>
    )
  if (!ring) return picture
  return <span data-frame={frame} className={`avatar-frame frame-${frame}`} style={{ width: size, height: size, padding: frame === 'dashed' ? Math.max(0, ring - 2) : ring }}>{picture}</span>
}

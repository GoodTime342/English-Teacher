import { useEffect, useState } from 'react'
import type { User } from './types'

/** The learner's profile picture, or their initials when there is none (or it will not load). */
export default function Avatar({ user, size = 36 }: { user: Pick<User, 'name' | 'avatar'>; size?: number }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [user.avatar])
  const box = { width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.4)) }
  if (user.avatar && !failed) {
    return <img data-avatar className="avatar" src={user.avatar} alt="" width={size} height={size} referrerPolicy="no-referrer" onError={() => setFailed(true)} style={{ ...box, objectFit: 'cover' }} />
  }
  return <div data-avatar-initials className="avatar" style={box}>{(user.name || '?').trim().slice(0, 2).toUpperCase()}</div>
}

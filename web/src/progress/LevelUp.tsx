import { useEffect, useRef, useState } from 'react'
import type { Backend } from '../backend'
import { useI18n } from '../i18n'

const STORE = 'talkwise.xpLevel' // the XP level last seen on this device
const EVERY = 45_000 // ask at most this often, when the learner moves to another page

function seen(): number | null {
  try {
    const n = Number(localStorage.getItem(STORE))
    return Number.isFinite(n) && n > 0 ? n : null
  } catch {
    return null
  }
}

function remember(n: number) {
  try {
    localStorage.setItem(STORE, String(n))
  } catch { /* storage unavailable: the next level-up is shown again after a reload, no harm */ }
}

/** A short celebration when the XP level went up since it was last seen on this device. The first look only remembers the level, so
 *  nobody is congratulated for the XP they had before this existed. Checked on a change of page, not more than every 45 seconds. */
export default function LevelUp({ backend, screen }: { backend: Backend; screen: string }) {
  const { t } = useI18n()
  const [level, setLevel] = useState<number | null>(null)
  const last = useRef(0)

  useEffect(() => {
    if (Date.now() - last.current < EVERY) return
    last.current = Date.now()
    backend.achievements().then((a) => {
      const now = a.xp_level?.level
      if (!now) return
      const before = seen()
      remember(now)
      if (before !== null && now > before) setLevel(now)
    }, () => undefined)
  }, [backend, screen])

  useEffect(() => {
    if (level === null) return
    const hide = setTimeout(() => setLevel(null), 6000)
    return () => clearTimeout(hide)
  }, [level])

  if (level === null) return null
  return (
    <div role="status" data-level-up={level} className="level-up" onClick={() => setLevel(null)}>
      <div className="card elev-md level-up-card">
        <div className="level-up-burst" aria-hidden>{'✦ ✧ ✦'}</div>
        <i className="ph ph-lightning" style={{ fontSize: 40, color: 'var(--color-accent)' }} />
        <div style={{ fontSize: 24, fontWeight: 600 }}>{t('arena.levelUp', { n: level })}</div>
        <div className="card-meta">{t('arena.levelUpText')}</div>
      </div>
    </div>
  )
}

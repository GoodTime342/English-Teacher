import Avatar from './Avatar'
import { useI18n, type Key } from './i18n'
import Mascot from './Mascot'
import { FRAMES, isFrame, isMascot, MASCOTS } from './mascots'
import type { Settings, User } from './types'

type Patch = Partial<Pick<Settings, 'mascot' | 'mascot_on' | 'frame'>>

/** Settings card to make the profile your own: a frame for the profile picture, a study buddy, and whether the buddy walks around
 *  while you learn. A choice applies at once. */
export default function ProfileLook({ user, onSetting }: { user: User; onSetting: (patch: Patch) => void }) {
  const { t } = useI18n()
  const { mascot, mascot_on, frame } = user.settings
  const picked = isMascot(mascot) ? mascot : null
  const on = mascot_on !== false

  return (
    <div className="card elev-sm" data-look style={{ padding: 18, gap: 18 }}>
      <div style={{ fontSize: 15, fontWeight: 500 }}>{t('look.title')}</div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 13, fontWeight: 500 }}>{t('look.frame')}</div>
        <div className="look-grid" role="group" aria-label={t('look.frame')}>
          {['', ...FRAMES].map((f) => (
            <button key={f || 'none'} type="button" className="look-pick" data-frame-pick={f || 'none'} aria-pressed={(isFrame(frame) ? frame : '') === f} onClick={() => onSetting({ frame: f })}>
              <Avatar user={user} size={52} frame={f} />
              {t(`look.frame.${f || 'none'}` as Key)}
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 13, fontWeight: 500 }}>{t('look.mascot')}</div>
        <div className="look-grid" role="group" aria-label={t('look.mascot')}>
          <button type="button" className="look-pick" data-mascot-pick="none" aria-pressed={!picked} onClick={() => onSetting({ mascot: '' })}>
            <span style={{ width: 52, height: 52, display: 'grid', placeItems: 'center', fontSize: 24, color: 'var(--color-neutral-400)' }}><i className="ph ph-prohibit" /></span>
            {t('look.mascot.none')}
          </button>
          {MASCOTS.map((m) => (
            <button key={m} type="button" className="look-pick" data-mascot-pick={m} aria-pressed={picked === m} onClick={() => onSetting({ mascot: m, mascot_on: true })}>
              <Mascot id={m} size={52} />
              <span>{t(`mascot.${m}.n` as Key)}</span>
              <span className="card-meta" style={{ lineHeight: 1.3 }}>{t(`mascot.${m}.t` as Key)}</span>
            </button>
          ))}
        </div>
        {picked && <div className="card-meta" data-mascot-blurb>{t(`mascot.${picked}.d` as Key)}</div>}
      </div>

      <button className="togglerow" type="button" data-mascot-toggle disabled={!picked} onClick={() => onSetting({ mascot_on: !on })} aria-pressed={picked ? on : false} aria-label={t('look.walk')} style={{ opacity: picked ? 1 : 0.5 }}>
        <span style={{ textAlign: 'left' }}>
          <span style={{ display: 'block', fontSize: 14, fontWeight: 500 }}>{t('look.walk')}</span>
          <span style={{ display: 'block', fontSize: 12, color: 'var(--color-neutral-400)' }}>{t('look.walkSub')}</span>
        </span>
        <span className="switch" style={{ background: picked && on ? 'var(--color-accent)' : 'var(--color-neutral-700)' }}><span style={{ left: picked && on ? 17 : 3 }} /></span>
      </button>
    </div>
  )
}

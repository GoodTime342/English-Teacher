import Avatar from './Avatar'
import { useI18n, type Key } from '../i18n'
import Mascot from './Mascot'
import { useBuddyWalk } from './useBuddyWalk'
import { FREE_LIMIT_EVENT } from '../backend'
import { FRAMES, isFrame, isMascot, MASCOTS, needsPremium } from './mascots'
import type { Settings, User } from '../types'

type Patch = Partial<Pick<Settings, 'mascot' | 'mascot_on' | 'nudge_on' | 'frame'>>
type Props = { user: User; onSetting: (patch: Patch) => void }

/** A Premium pick by a learner without Premium is not saved: the page offers Premium instead (the same notice as a used-up free limit). */
const offerPremium = () => window.dispatchEvent(new CustomEvent(FREE_LIMIT_EVENT, { detail: 'look' }))
const Lock = () => <i className="ph ph-crown" aria-hidden style={{ position: 'absolute', top: 6, right: 6, fontSize: 14, color: 'var(--color-accent)' }} />

/** The frame for the profile picture. A choice applies at once. */
export function FramePicker({ user, onSetting }: Props) {
  const { t } = useI18n()
  const { frame } = user.settings
  return (
    <div data-frame-picker style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ fontSize: 13, fontWeight: 500 }}>{t('look.frame')}</div>
      <div className="look-grid" role="group" aria-label={t('look.frame')}>
        {['', ...FRAMES].map((f) => (
          <button key={f || 'none'} type="button" className="look-pick" data-frame-pick={f || 'none'} aria-pressed={(isFrame(frame) ? frame : '') === f} onClick={() => (needsPremium('frame', f) && !user.premium ? offerPremium() : onSetting({ frame: f }))} style={{ position: 'relative' }}>
            {needsPremium('frame', f) && !user.premium && <Lock />}
            <Avatar user={user} size={52} frame={f} />
            {t(`look.frame.${f || 'none'}` as Key)}
          </button>
        ))}
      </div>
    </div>
  )
}

/** The study buddy, and whether it walks around while you learn. A choice applies at once. Used in the profile pop-up and in Settings. */
export function BuddyPicker({ user, onSetting }: Props) {
  const { t } = useI18n()
  const { mascot, mascot_on } = user.settings
  const nudgeOn = user.settings.nudge_on !== false // on unless turned off
  const picked = isMascot(mascot) ? mascot : null
  const { on, set, narrow } = useBuddyWalk({ mascot_on }, onSetting)
  return (
    <div data-buddy-picker style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 13, fontWeight: 500 }}>{t('look.mascot')}</div>
        <div className="look-grid" role="group" aria-label={t('look.mascot')}>
          <button type="button" className="look-pick" data-mascot-pick="none" aria-pressed={!picked} onClick={() => onSetting({ mascot: '' })}>
            <span style={{ width: 52, height: 52, display: 'grid', placeItems: 'center', fontSize: 24, color: 'var(--color-neutral-400)' }}><i className="ph ph-prohibit" /></span>
            {t('look.mascot.none')}
          </button>
          {MASCOTS.map((m) => (
            <button key={m} type="button" className="look-pick" data-mascot-pick={m} aria-pressed={picked === m} onClick={() => (needsPremium('mascot', m) && !user.premium ? offerPremium() : (onSetting({ mascot: m, mascot_on: true }), narrow && set(true)))} style={{ position: 'relative' }}>
              {needsPremium('mascot', m) && !user.premium && <Lock />}
              <Mascot id={m} size={52} />
              <span>{t(`mascot.${m}.n` as Key)}</span>
              <span className="card-meta" style={{ lineHeight: 1.3 }}>{t(`mascot.${m}.t` as Key)}</span>
            </button>
          ))}
        </div>
        {picked && <div className="card-meta" data-mascot-blurb>{t(`mascot.${picked}.d` as Key)}</div>}
      </div>

      <button className="togglerow" type="button" data-mascot-toggle disabled={!picked} onClick={() => set(!on)} aria-pressed={picked ? on : false} aria-label={t('look.walk')} style={{ opacity: picked ? 1 : 0.5 }}>
        <span style={{ textAlign: 'left' }}>
          <span style={{ display: 'block', fontSize: 14, fontWeight: 500 }}>{t('look.walk')}</span>
          <span style={{ display: 'block', fontSize: 12, color: 'var(--color-neutral-400)' }}>{t(narrow ? 'look.walkPhone' : 'look.walkSub')}</span>
        </span>
        <span className="switch" data-on={picked && on}><span /></span>
      </button>

      <button className="togglerow" type="button" data-nudge-toggle disabled={!picked} onClick={() => onSetting({ nudge_on: !nudgeOn })} aria-pressed={picked ? nudgeOn : false} aria-label={t('look.nudge')} style={{ opacity: picked ? 1 : 0.5 }}>
        <span style={{ textAlign: 'left' }}>
          <span style={{ display: 'block', fontSize: 14, fontWeight: 500 }}>{t('look.nudge')}</span>
          <span style={{ display: 'block', fontSize: 12, color: 'var(--color-neutral-400)' }}>{t('look.nudgeSub')}</span>
        </span>
        <span className="switch" data-on={picked && nudgeOn}><span /></span>
      </button>
    </div>
  )
}

/** Frame and buddy together: the "make it yours" part of the profile pop-up. */
export default function ProfileLook({ user, onSetting }: Props) {
  return (
    <div data-look style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <FramePicker user={user} onSetting={onSetting} />
      <BuddyPicker user={user} onSetting={onSetting} />
    </div>
  )
}

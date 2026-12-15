import { useEffect, useState } from 'react'
import { VOCAB_CHANGED, type Backend } from '../backend'
import { useI18n } from '../i18n'
import Avatar from '../profile/Avatar'
import type { User, VocabProgress } from '../types'

/** The account controls show the learner's picture, name, level and streak. */
export default function SideMe({ backend, user, inRail, onOpen, onLogout }: { backend: Backend; user: User; inRail: boolean; onOpen: () => void; onLogout: () => void }) {
  const { t } = useI18n()
  const [progress, setProgress] = useState<VocabProgress | null>(null)
  useEffect(() => {
    const load = () => backend.vocabProgress().then(setProgress, () => undefined)
    load()
    window.addEventListener(VOCAB_CHANGED, load) // a review keeps the streak: the line follows
    return () => window.removeEventListener(VOCAB_CHANGED, load)
  }, [backend])
  const streak = progress?.streak ?? 0
  return (
    <div className="me">
      <button type="button" className="me-open" data-me-open aria-label={t('prof.title')} title={t('prof.title')} onClick={onOpen}>
        <Avatar user={user} size={inRail ? 32 : 36} frame={user.settings.frame} />
        <span className="me-details">
          <span className="me-name">{user.name || t('common.learner')}</span>
          <span className="me-sub" data-me-streak={streak}>
            {t('common.levelLabel', { level: user.level })}
            {streak > 0 && ` · ${t('side.streak', { n: streak })}`}
            {backend.offline ? ` · ${t('common.offline')}` : ''}
          </span>
        </span>
      </button>
      <button type="button" className={`btn ${inRail ? 'btn-ghost' : 'btn-primary'} me-out`} onClick={onLogout} aria-label={t('common.logout')} title={t('common.logout')}>
        <i className="ph ph-sign-out" aria-hidden="true" />
        {!inRail && <span className="me-out-label">{t('common.logout')}</span>}
      </button>
    </div>
  )
}

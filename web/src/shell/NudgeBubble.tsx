import { useI18n } from '../i18n'
import type { Speech } from './nudgeBus'

export type Edge = { v: 'above' | 'below'; h: 'start' | 'center' | 'end' }

/** A comic-book speech bubble with a tail pointing at the buddy; tapping the words goes to what they talk about, the cross closes it. */
export default function NudgeBubble({ speech, edge }: { speech: Speech; edge: Edge }) {
  const { t } = useI18n()
  return (
    <div className="nudge-bubble" role="status" aria-live="polite" data-buddy-nudge={speech.nudge.text} data-cheer={speech.nudge.cheer} data-v={edge.v} data-h={edge.h}>
      <button type="button" className="nudge-bubble-text" data-nudge-go onClick={speech.go}>{speech.text}</button>
      <button type="button" className="nudge-bubble-x" data-nudge-close aria-label={t('common.close')} onClick={speech.close}><i className="ph ph-x" /></button>
    </div>
  )
}

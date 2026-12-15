import { useI18n } from '../i18n'
import type { Nudge } from './nudgeLines'

export type Edge = { v: 'above' | 'below'; h: 'start' | 'center' | 'end' }
export type Speech = { text: string; go: () => void; close: () => void } & (
  { kind: 'nudge'; nudge: Nudge } | { kind: 'guide' }
)

/** A comic-book speech bubble with a tail pointing at the buddy; tapping the words goes to what they talk about, the cross closes it. */
export default function NudgeBubble({ speech, edge }: { speech: Speech; edge: Edge }) {
  const { t } = useI18n()
  const nudge = speech.kind === 'nudge' ? speech.nudge : undefined
  return (
    <div className="nudge-bubble" data-buddy-nudge={nudge?.text} data-buddy-guide={speech.kind === 'guide' || undefined} data-cheer={nudge?.cheer} data-v={edge.v} data-h={edge.h}>
      {speech.kind === 'guide' ? (
        <>
          <p className="nudge-bubble-guide">{speech.text}</p>
          <button type="button" className="btn btn-secondary btn-sm" data-nudge-go onClick={speech.go}>{t('look.buddyGuide')}</button>
        </>
      ) : <button type="button" className="nudge-bubble-text" data-nudge-go onClick={speech.go}>{speech.text}</button>}
      <button type="button" className="nudge-bubble-x" data-nudge-close aria-label={t('common.close')} onClick={speech.close}><i className="ph ph-x" /></button>
    </div>
  )
}

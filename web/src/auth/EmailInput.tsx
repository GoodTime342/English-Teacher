import { useI18n } from '../i18n'
import { expandEmail, hideGmailTip, isBareName, useGmailTip } from './gmailHint'

/** The email box: type just the part before the @ for a Gmail address (it is completed to @gmail.com when the form is sent, and shown as it
 *  will be used while typing: nothing changes when the box is left, or the button the learner is about to press would move). A note says so until the learner says they know, and it is not shown again. */
export default function EmailInput({ id, value, onChange, autoFocus = false }: { id: string; value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  const { t } = useI18n()
  const tip = useGmailTip()
  const bare = isBareName(value)
  return (
    <>
      <input id={id} data-ef="email" className="input" type="email" autoComplete="email" inputMode="email" autoCapitalize="none" autoFocus={autoFocus} value={value} onChange={(e) => onChange(e.target.value)} />
      {bare && <div data-gmail-preview className="auth-preview">{t('em.gmailUse', { email: expandEmail(value) })}</div>}
      {tip && !value.includes('@') && (
        <div data-gmail-tip className="auth-tip">
          <span><i className="ph ph-lightbulb" style={{ marginRight: 4, color: 'var(--color-accent-ink)' }} />{t('em.gmailTip')}</span>
          <button type="button" className="btn btn-ghost" data-gmail-hide onClick={hideGmailTip}>{t('em.gmailGot')}</button>
        </div>
      )}
    </>
  )
}

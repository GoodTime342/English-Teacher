import { useI18n } from '../i18n'

/** The red star after the label of a field that must be filled in. Read out as "required" by screen readers. */
export default function Req() {
  const { t } = useI18n()
  return <span className="req" role="img" aria-label={t('form.required')} title={t('form.required')}> *</span>
}

/** The line that explains the star, under a form that has both required and optional fields. */
export function RequiredNote() {
  const { t } = useI18n()
  return <div className="card-meta" data-required-note><span className="req" aria-hidden="true">*</span> {t('form.required')}</div>
}

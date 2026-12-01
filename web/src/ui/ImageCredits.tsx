import { picturesSetsIn } from './credits'
import { useI18n } from '../i18n'

const link = (href: string, text: string) => <a href={href} target="_blank" rel="noreferrer" style={{ color: 'inherit', textDecoration: 'underline' }}>{text}</a>

/** The credit the ARASAAC and OpenMoji licences ask for, shown only when a picture from that set is on the page. */
export default function ImageCredits({ images }: { images: readonly (string | null | undefined)[] }) {
  const { t } = useI18n()
  const sets = picturesSetsIn(images)
  if (!sets.length) return null
  return (
    <div className="card-meta" data-credits style={{ flexWrap: 'wrap', lineHeight: 1.5 }}>
      {sets.includes('arasaac') && <span data-credit="arasaac">{t('credit.pictograms')}: Sergio Palao, {link('https://arasaac.org', 'ARASAAC')}, Gobierno de Aragón, {link('https://creativecommons.org/licenses/by-nc-sa/4.0/', 'CC BY-NC-SA')}.</span>}
      {sets.includes('openmoji') && <span data-credit="openmoji">{t('credit.emoji')}: {link('https://openmoji.org', 'OpenMoji')}, {link('https://creativecommons.org/licenses/by-sa/4.0/', 'CC BY-SA 4.0')}.</span>}
    </div>
  )
}

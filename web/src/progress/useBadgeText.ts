import { useI18n, type Key } from '../i18n'

/** Translated badge text. A badge the app has no text for yet shows its id rather than a raw key. */
export function useBadgeText() {
  const { t } = useI18n()
  return (id: string, part: 'name' | 'desc') => {
    const key = `badge.${id}.${part}` as Key
    const text = t(key)
    return text === key ? id.replace(/_/g, ' ') : text
  }
}

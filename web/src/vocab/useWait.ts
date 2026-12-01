import { useI18n, type Key } from '../i18n'
import { waitParts } from './srs'

/** The wait of a level as words ("2 hours", "1 day"). */
export function useWait() {
  const { t } = useI18n()
  return (minutes: number) => {
    const w = waitParts(minutes)
    return t(`srs.${w.unit}` as Key, { n: w.n })
  }
}

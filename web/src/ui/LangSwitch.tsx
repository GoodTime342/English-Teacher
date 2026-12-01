import { useI18n, type Lang } from '../i18n'
import Segmented from './Segmented'

const OPTIONS: { value: Lang; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'vi', label: 'Tiếng Việt' },
]

/** Language names are always written in their own language, so they stay readable after a wrong pick. */
export default function LangSwitch({ onChange }: { onChange?: (l: Lang) => void }) {
  const { lang, setLang } = useI18n()
  return <Segmented options={OPTIONS} value={lang} onChange={(l) => (setLang(l), onChange?.(l))} label="Language / Ngôn ngữ" />
}

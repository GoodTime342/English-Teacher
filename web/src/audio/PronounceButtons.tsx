import { useI18n } from '../i18n'
import { speak, supported, useAccents, type Accent } from './speech'

const ACCENTS: Accent[] = ['uk', 'us']

/** Two small buttons that read a word aloud, in a British (UK) and an American (US) voice. A button is off when the
 *  device has no voice of that accent. `onProgress` follows the voice word by word (the character it reaches; -1 at the start, null at
 *  the end), for karaoke. */
export default function PronounceButtons({ word, onProgress }: { word: string; onProgress?: (charIndex: number | null) => void }) {
  const { t } = useI18n()
  const has = useAccents()
  return (
    <span data-pronounce style={{ display: 'inline-flex', gap: 4 }}>
      {ACCENTS.map((a) => {
        const off = !supported() || !has[a]
        return (
          <button
            key={a} type="button" className="btn btn-secondary btn-sm" data-pronounce-btn={a} disabled={off}
            aria-label={t(a === 'uk' ? 'speak.hearUk' : 'speak.hearUs', { word })}
            title={off ? t('speak.noVoice', { accent: t(a === 'uk' ? 'speak.ukName' : 'speak.usName') }) : t(a === 'uk' ? 'speak.hearUk' : 'speak.hearUs', { word })}
            onClick={() => speak(word, onProgress ? { accent: a, onstart: () => onProgress(-1), onboundary: (c) => onProgress(c), onend: () => onProgress(null) } : { accent: a })}
          >
            <i className="ph ph-speaker-high" aria-hidden />{t(a === 'uk' ? 'speak.uk' : 'speak.us')}
          </button>
        )
      })}
    </span>
  )
}

import AddWord from './AddWord'
import ImportWords from './ImportWords'
import type { Backend } from '../backend'
import { useLoad } from '../ui/hooks'
import { useI18n } from '../i18n'
import type { Level } from '../types'

/** Add words of your own to your list: one at a time (left), or many from a CSV / JSON file dropped on the dashed area (right). */
export default function WordsPanel({ backend, imagesEnabled, pictureSearch, initialWord, onAdded, onClose }: { backend: Backend; imagesEnabled: boolean; pictureSearch: boolean; initialWord?: string; onAdded: () => void; onClose: () => void }) {
  const { t } = useI18n()
  const me = useLoad(() => backend.me()) // for the level the form starts on
  const defaultLevel: Level = me.data?.level ?? 'B1'
  return (
    <div className="card elev-sm" data-words-panel style={{ padding: 18, gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
        <div>
          <div style={{ fontSize: 15, fontWeight: 500 }}>{t(initialWord ? 'vocab.addTitle' : 'vocab.addListTitle')}</div>
          <div style={{ fontSize: 12, color: 'var(--color-neutral-400)' }}>{t(initialWord ? 'vocab.addSub' : 'vocab.addListSub')}</div>
        </div>
        <button type="button" className="btn btn-ghost" onClick={onClose}>{t('vocab.addClose')}</button>
      </div>
      {!initialWord && <ImportWords backend={backend} onAdded={onAdded} />}
      {initialWord && <div className="words-split">
        <AddWord backend={backend} defaultLevel={defaultLevel} imagesEnabled={imagesEnabled} pictureSearch={pictureSearch} initialWord={initialWord} buddy={me.data?.settings.mascot} onAdded={onAdded} />
        <div className="words-split-side">
          <div style={{ fontSize: 14, fontWeight: 500 }}>{t('imp.title')}</div>
          <ImportWords backend={backend} onAdded={onAdded} />
        </div>
      </div>}
    </div>
  )
}

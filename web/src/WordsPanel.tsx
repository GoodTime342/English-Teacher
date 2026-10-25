import { useState } from 'react'
import AddWord from './AddWord'
import type { Backend } from './backend'
import { useLoad } from './hooks'
import { useI18n } from './i18n'
import ImportWords from './ImportWords'
import Segmented from './Segmented'
import type { Level } from './types'

/** Add words to your own list: one at a time, or many from a file. */
export default function WordsPanel({ backend, imagesEnabled, pictureSearch, initialWord, onAdded, onClose }: { backend: Backend; imagesEnabled: boolean; pictureSearch: boolean; initialWord?: string; onAdded: () => void; onClose: () => void }) {
  const { t } = useI18n()
  const [mode, setMode] = useState<'one' | 'file'>('one')
  const me = useLoad(() => backend.me()) // for the level the form starts on
  const defaultLevel: Level = me.data?.level ?? 'B1'
  return (
    <div className="card elev-sm" data-words-panel style={{ padding: 18, gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
        <div>
          <div style={{ fontSize: 15, fontWeight: 500 }}>{t('vocab.addTitle')}</div>
          <div style={{ fontSize: 12, color: 'var(--color-neutral-400)' }}>{t('vocab.addSub')}</div>
        </div>
        <button type="button" className="btn btn-ghost" onClick={onClose}>{t('vocab.addClose')}</button>
      </div>
      <div style={{ alignSelf: 'flex-start' }}>
        <Segmented label={t('vocab.add')} value={mode} onChange={setMode} options={[{ value: 'one', label: t('vocab.modeOne') }, { value: 'file', label: t('vocab.modeFile') }]} />
      </div>
      {mode === 'one' ? <AddWord backend={backend} defaultLevel={defaultLevel} imagesEnabled={imagesEnabled} pictureSearch={pictureSearch} initialWord={initialWord} onAdded={onAdded} /> : <ImportWords backend={backend} onAdded={onAdded} />}
    </div>
  )
}

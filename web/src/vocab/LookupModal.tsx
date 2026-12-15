import { useRef } from 'react'
import type { Backend } from '../backend'
import Dictionary from './DictionaryTab'
import { useI18n } from '../i18n'
import Modal from '../ui/Modal'

/** Quick access to the same bilingual dictionary and vocabulary actions as the home page. */
export default function LookupModal({ backend, onAddOwn, onClose }: { backend: Backend; onAddOwn: (word: string) => void; onClose: () => void }) {
  const { t } = useI18n()
  const search = useRef<HTMLInputElement>(null)
  return (
    <Modal title={t('fab.lookupTitle')} onClose={onClose} width={600} className="lookup-palette" initialFocus={search}>
      <div data-lookup-modal className="lookup">
        <Dictionary backend={backend} searchRef={search} onAdded={() => undefined} onAddOwn={(w) => (onClose(), onAddOwn(w))} />
      </div>
    </Modal>
  )
}

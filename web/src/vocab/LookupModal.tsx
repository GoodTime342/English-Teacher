import type { Backend } from '../backend'
import Dictionary from './DictionaryTab'
import { useI18n } from '../i18n'
import Modal from '../ui/Modal'

/** The dictionary in a window, from the look-up button above the chatbot: type an English word, or Vietnamese to find the English word,
 *  and add what you find to your list. */
export default function LookupModal({ backend, onAddOwn, onClose }: { backend: Backend; onAddOwn: (word: string) => void; onClose: () => void }) {
  const { t } = useI18n()
  return (
    <Modal title={t('fab.lookupTitle')} onClose={onClose} width={640}>
      <div data-lookup-modal className="lookup">
        <Dictionary backend={backend} onAdded={() => undefined} onAddOwn={(w) => (onClose(), onAddOwn(w))} />
      </div>
    </Modal>
  )
}

import { useState } from 'react'
import { pickedFor, startDefinition, textFor, toChoice, type Choice } from './addChoice'
import { senses as splitSenses } from './dictionary'
import { useI18n, type Key } from './i18n'
import Modal from './Modal'
import PronounceButtons from './PronounceButtons'
import type { DictionaryWord } from './types'
import { POS_LIST } from './wordForm'

/** Adding a word to the learner's own list after looking at it: the dictionary's meanings may not be what they meant, so they choose
 *  which meanings to keep, and can change the definition and the example. `only` is the meaning whose + was pressed. */
export default function AddMeaning({ entry, only, busy, error, onSave, onClose }: { entry: DictionaryWord; only?: number; busy: boolean; error: boolean; onSave: (c: Choice) => void; onClose: () => void }) {
  const { t } = useI18n()
  const all = splitSenses(entry.definition_vi)
  const [picked, setPicked] = useState<number[]>(() => pickedFor(entry, only))
  const [definition, setDefinition] = useState(() => startDefinition(entry, only))
  const [typed, setTyped] = useState(() => !!entry.my_definition && only === undefined) // the learner's own words: the picks stop rewriting the box
  const [example, setExample] = useState(() => entry.my_example || entry.example)
  const editing = entry.in_my_list

  const toggle = (i: number) => {
    const next = picked.includes(i) ? picked.filter((x) => x !== i) : [...picked, i]
    setPicked(next)
    if (!typed) setDefinition(textFor(all, next))
  }

  return (
    <Modal title={t(editing ? 'addm.titleEdit' : 'addm.title')} onClose={onClose} width={520}>
      <div data-add-meaning style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
          <span data-add-word style={{ fontSize: 26, fontWeight: 500 }}>{entry.word}</span>
          {entry.pos && <span className="card-meta" style={{ textTransform: 'uppercase', letterSpacing: '.06em', fontWeight: 600 }}>{(POS_LIST as readonly string[]).includes(entry.pos) ? t(`pos.${entry.pos}` as Key) : entry.pos}</span>}
          {entry.phonetic && <span className="card-meta">{entry.phonetic}</span>}
          <PronounceButtons word={entry.word} />
        </div>

        {all.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>{t('addm.meanings')}</div>
            {all.map((m, i) => {
              const on = picked.includes(i)
              return (
                <div key={i} data-add-sense={i} data-picked={on} style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--color-divider)' }}>
                  <span style={{ fontSize: 14, overflowWrap: 'anywhere' }}>{m}</span>
                  <button type="button" className={`btn ${on ? 'btn-primary' : 'btn-secondary'}`} data-add-pick={i} aria-pressed={on} onClick={() => toggle(i)} style={{ padding: '4px 14px', flex: 'none' }}>
                    {on ? <><i className="ph ph-check" /> {t('addm.picked')}</> : t('addm.pick')}
                  </button>
                </div>
              )
            })}
          </div>
        )}

        <div className="field">
          <label htmlFor="add-def" style={{ fontWeight: 600 }}>{t('addm.definition')}</label>
          <textarea id="add-def" data-add-definition className="input" rows={3} maxLength={500} value={definition} placeholder={all.length ? '' : t('addm.noMeaning')} onChange={(e) => (setDefinition(e.target.value), setTyped(true))} style={{ borderRadius: 14, padding: 12 }} />
          <div className="card-meta">{t('addm.hint')}</div>
        </div>
        <div className="field">
          <label htmlFor="add-ex" style={{ fontWeight: 600 }}>{t('addm.example')}</label>
          <textarea id="add-ex" data-add-example className="input" rows={2} maxLength={300} value={example} onChange={(e) => setExample(e.target.value)} style={{ borderRadius: 14, padding: 12 }} />
        </div>

        {error && <div role="alert" data-add-error style={{ color: 'var(--color-danger)', fontSize: 13 }}>{t('vocab.errGeneric')}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-ghost" data-add-cancel onClick={onClose}>{t('addm.cancel')}</button>
          <button type="button" className="btn btn-primary" data-add-save disabled={busy || (all.length > 0 && picked.length === 0 && !definition.trim())} onClick={() => onSave(toChoice(all, picked, definition, example))}>{t(editing ? 'addm.saveEdit' : 'addm.save')}</button>
        </div>
      </div>
    </Modal>
  )
}

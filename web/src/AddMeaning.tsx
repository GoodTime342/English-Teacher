import { useEffect, useState } from 'react'
import { IMAGE_ERRORS } from './AddWord'
import { pickedFor, pictureChoice, posLevelChoice, startDefinition, textFor, toChoice, type AddChoice, type Pic } from './addChoice'
import type { Backend } from './backend'
import { senses as splitSenses } from './dictionary'
import { useI18n, type Key } from './i18n'
import Req from './Req'
import { imageProblem, resizeImage } from './image'
import Modal from './Modal'
import PictureButton from './PictureButton'
import PronounceButtons from './PronounceButtons'
import { LEVELS, type DictionaryWord, type PictureCandidate } from './types'
import { POS_LIST } from './wordForm'

const THUMBS = 8 // the pictures shown from the search

/** Adding a word to the learner's own list after looking at it: the dictionary's meaning may not be what they meant, so they choose which
 *  meanings to keep, can change the definition, the example, the part of speech and the level, and give the word a picture (found on the
 *  web or their own). `only` is the meaning whose + was pressed. */
export default function AddMeaning({ backend, entry, only, busy, error, onSave, onClose }: { backend: Backend; entry: DictionaryWord; only?: number; busy: boolean; error: Key | null; onSave: (c: AddChoice) => void; onClose: () => void }) {
  const { t } = useI18n()
  const all = splitSenses(entry.definition_vi)
  const [picked, setPicked] = useState<number[]>(() => pickedFor(entry, only))
  const [definition, setDefinition] = useState(() => startDefinition(entry, only))
  const [typed, setTyped] = useState(() => !!entry.my_definition && only === undefined) // the learner's own words: the picks stop rewriting the box
  const [example, setExample] = useState(() => entry.my_example || entry.example)
  const [pos, setPos] = useState(() => entry.my_pos || entry.pos)
  const [level, setLevel] = useState(() => entry.my_level || entry.level)
  const [pic, setPic] = useState<Pic | null>(() => (entry.my_image ? { kind: 'keep', preview: entry.my_image } : null))
  const [found, setFound] = useState<PictureCandidate[] | null>(null) // the web search; null: not yet or not available
  const [searching, setSearching] = useState(true)
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set())
  const [uploading, setUploading] = useState(false)
  const [problem, setProblem] = useState<Key | null>(null)
  const editing = entry.in_my_list

  // the pictures the web has for the word, shown to choose from as soon as the box opens (it is only a search: nothing is kept yet)
  useEffect(() => {
    let alive = true
    backend.dictionaryPictures(entry.id, '').then(
      (r) => alive && (setFound(r.items.slice(0, THUMBS)), setSearching(false)),
      () => alive && (setFound(null), setSearching(false)), // the search is off or failed: the learner can still upload
    )
    return () => { alive = false }
  }, [backend, entry.id])
  useEffect(() => () => { if (pic?.kind === 'upload') URL.revokeObjectURL(pic.preview) }, [pic])

  const toggle = (i: number) => {
    const next = picked.includes(i) ? picked.filter((x) => x !== i) : [...picked, i]
    setPicked(next)
    if (!typed) setDefinition(textFor(all, next))
  }

  async function upload(file: File) {
    setProblem(null)
    setUploading(true)
    try {
      const small = await resizeImage(file)
      const name = await backend.uploadImage(small)
      setPic({ kind: 'upload', file: name, preview: URL.createObjectURL(small) })
    } catch (err) {
      setProblem(IMAGE_ERRORS[imageProblem(err)])
    } finally {
      setUploading(false)
    }
  }

  const shown = (found ?? []).filter((c) => !broken.has(c.url))
  const chosenUrl = pic?.kind === 'web' ? pic.url : null
  const preview = pic ? (pic.kind === 'web' ? pic.thumb : pic.preview) : null
  const posOptions = (POS_LIST as readonly string[]).includes(entry.pos) || !entry.pos ? POS_LIST : [...POS_LIST, entry.pos]
  const save = () => onSave({ ...toChoice(all, picked, definition, example), ...posLevelChoice(entry, pos, level), ...pictureChoice(pic, !!entry.my_image) })

  return (
    <Modal title={t(editing ? 'addm.titleEdit' : 'addm.title')} onClose={onClose} width={560}>
      <div data-add-meaning style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
          <span data-add-word style={{ fontSize: 26, fontWeight: 500 }}>{entry.word}</span>
          {entry.phonetic && <span className="card-meta">{entry.phonetic}</span>}
          <PronounceButtons word={entry.word} />
        </div>

        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <div className="field" style={{ flex: '1 1 160px' }}>
            <label htmlFor="am-pos" style={{ fontWeight: 600 }}>{t('addm.pos')}</label>
            <select id="am-pos" data-add-pos className="input" value={pos} onChange={(e) => setPos(e.target.value)}>
              {posOptions.map((p) => <option key={p} value={p}>{(POS_LIST as readonly string[]).includes(p) ? t(`pos.${p}` as Key) : p}</option>)}
            </select>
          </div>
          <div className="field" style={{ flex: '1 1 120px' }}>
            <label htmlFor="am-level" style={{ fontWeight: 600 }}>{t('addm.level')}</label>
            <select id="am-level" data-add-level className="input" value={level} onChange={(e) => setLevel(e.target.value)}>
              <option value="">{t('addm.levelNone')}</option>
              {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </div>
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
          <label htmlFor="add-def" style={{ fontWeight: 600 }}>{t('addm.definition')}{all.length === 0 && <Req />}</label>
          <textarea id="add-def" data-add-definition className="input" rows={3} maxLength={500} value={definition} placeholder={all.length ? '' : t('addm.noMeaning')} onChange={(e) => (setDefinition(e.target.value), setTyped(true))} style={{ borderRadius: 14, padding: 12 }} />
          <div className="card-meta">{t('addm.hint')}</div>
        </div>
        <div className="field">
          <label htmlFor="add-ex" style={{ fontWeight: 600 }}>{t('addm.example')}</label>
          <textarea id="add-ex" data-add-example className="input" rows={2} maxLength={300} value={example} onChange={(e) => setExample(e.target.value)} style={{ borderRadius: 14, padding: 12 }} />
        </div>

        <div data-add-picture style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 14, fontWeight: 600 }}>{t('addm.picture')}</span>
            {preview && <img data-add-preview src={preview} alt="" width={44} height={44} referrerPolicy="no-referrer" style={{ width: 44, height: 44, objectFit: 'cover', borderRadius: 10, background: '#fff' }} />}
            {pic && <button type="button" className="btn btn-ghost" data-add-picture-remove onClick={() => setPic(null)} style={{ padding: '2px 10px', fontSize: 12 }}>{t('addm.removePicture')}</button>}
          </div>
          <div className="card-meta">{t('addm.pictureHint')} {t('upload.hint')}</div>
          <div data-add-candidates style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))', gap: 8 }}>
            <PictureButton busy={uploading} onFile={upload}><i className="ph ph-upload-simple" />{t('addm.upload')}</PictureButton>
            {searching && <span role="status" className="card-meta" data-add-searching style={{ alignSelf: 'center' }}>{t('addm.searching')}</span>}
            {shown.map((c) => {
              const on = chosenUrl === c.url
              return (
                <button key={c.url} type="button" className="card" data-add-candidate aria-pressed={on} title={c.title} aria-label={`${t('pic.use')}: ${c.title}`} onClick={() => setPic(on ? null : { kind: 'web', url: c.url, thumb: c.thumb, credit: c.credit })} style={{ padding: 4, border: 0, cursor: 'pointer', boxShadow: on ? '0 0 0 3px var(--color-accent)' : undefined, background: '#fff', position: 'relative' }}>
                  <img src={c.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => (e.currentTarget.dataset.retried ? setBroken((s) => new Set(s).add(c.url)) : ((e.currentTarget.dataset.retried = '1'), (e.currentTarget.src = c.url)))} style={{ width: '100%', height: 84, objectFit: 'cover', borderRadius: 8, display: 'block' }} />
                  {on && <i className="ph ph-check-circle" aria-hidden style={{ position: 'absolute', right: 8, top: 8, color: 'var(--color-accent)', fontSize: 20, background: '#fff', borderRadius: '50%' }} />}
                </button>
              )
            })}
          </div>
          {!searching && found !== null && shown.length === 0 && <div className="card-meta" data-add-no-pictures>{t('addm.noPictures')}</div>}
        </div>

        {(error || problem) && <div role="alert" data-add-error style={{ color: 'var(--color-danger)', fontSize: 13 }}>{t((error ?? problem) as Key)}</div>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-ghost" data-add-cancel onClick={onClose}>{t('addm.cancel')}</button>
          <button type="button" className="btn btn-primary" data-add-save disabled={busy || uploading || (all.length > 0 && picked.length === 0 && !definition.trim())} onClick={save}>{busy ? t('addm.saving') : t(editing ? 'addm.saveEdit' : 'addm.save')}</button>
        </div>
      </div>
    </Modal>
  )
}

/** The message for an add that failed: a picture that could not be kept says so, anything else is a plain failure. */
export function addProblem(code: string | null | undefined): Key {
  if (!code) return 'vocab.errGeneric'
  if (code.startsWith('fetch_')) return 'pic.errFetch'
  if (code === 'images_disabled') return 'vocab.errImagesOff'
  if (code === 'rate_limited') return 'pic.errRate'
  if (code === 'image_invalid' || code === 'image_too_big') return 'vocab.errImage'
  return 'vocab.errGeneric'
}


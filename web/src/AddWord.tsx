import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Backend } from './backend'
import { useI18n, type Key } from './i18n'
import { imageProblem, resizeImage, type ImageProblem } from './image'
import PictureButton from './PictureButton'
import { LEVELS, type Level } from './types'
import { POS_LIST, WORD_MAX, apiErrorCode, checkWord, normalizeWord } from './wordForm'

const API_ERRORS: Record<string, Key> = { word_invalid: 'vocab.errLetters', pos_invalid: 'vocab.errPos', level_invalid: 'vocab.errGeneric', already_in_list: 'vocab.errDup', too_many_words: 'vocab.errLimit', image_invalid: 'vocab.errImage', image_too_big: 'vocab.errImageBig', images_disabled: 'vocab.errImagesOff' }
const PROBLEMS: Record<string, Key> = { empty: 'vocab.errEmpty', long: 'vocab.errLong', letters: 'vocab.errLetters' }
export const IMAGE_ERRORS: Record<ImageProblem, Key> = { image_unreadable: 'vocab.errImage', image_invalid: 'vocab.errImage', image_too_big: 'vocab.errImageBig', images_disabled: 'vocab.errImagesOff', upload_failed: 'vocab.errImageUpload' }

type Note = { kind: 'ok' | 'error'; text: string }
type Picture = { imageKey: string; preview: string } // imageKey is the name the picture has in storage

/** One word of the learner's own: the word, its part of speech and level, and optionally a meaning, an example and a picture. */
export default function AddWord({ backend, defaultLevel, imagesEnabled, onAdded }: { backend: Backend; defaultLevel: Level; imagesEnabled: boolean; onAdded: () => void }) {
  const { t } = useI18n()
  const [word, setWord] = useState('')
  const [pos, setPos] = useState('')
  const [level, setLevel] = useState<Level | ''>('') // empty until the learner picks one: then it is the learner's own level
  const [meaning, setMeaning] = useState('')
  const [example, setExample] = useState('')
  const [picture, setPicture] = useState<Picture | null>(null)
  const [uploading, setUploading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<Note | null>(null)
  const wordInput = useRef<HTMLInputElement>(null)

  // free the preview when the picture is replaced, removed or the form goes away
  useEffect(() => () => { if (picture) URL.revokeObjectURL(picture.preview) }, [picture])

  async function choosePicture(file: File) {
    setNote(null)
    setUploading(true)
    try {
      const small = await resizeImage(file)
      const imageKey = await backend.uploadImage(small)
      setPicture({ imageKey, preview: URL.createObjectURL(small) })
    } catch (err) {
      setNote({ kind: 'error', text: t(IMAGE_ERRORS[imageProblem(err)]) })
    } finally {
      setUploading(false)
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const problem = checkWord(word)
    if (problem) return setNote({ kind: 'error', text: t(PROBLEMS[problem]) })
    if (!pos) return setNote({ kind: 'error', text: t('vocab.errPos') })
    setBusy(true)
    try {
      const r = await backend.createWord({ word, pos, level: level || defaultLevel, definition: meaning, example, image_key: picture ? picture.imageKey : undefined })
      setNote({ kind: 'ok', text: t(r.existing ? 'vocab.addedShared' : 'vocab.added', { word: r.word.word }) })
      setWord('')
      setMeaning('')
      setExample('')
      setPicture(null) // the picture belongs to the word just added
      onAdded()
      wordInput.current?.focus() // the part of speech and level stay, since a batch of words is often alike
    } catch (err) {
      setNote({ kind: 'error', text: t(API_ERRORS[apiErrorCode(err) ?? ''] ?? 'vocab.errGeneric') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form data-add-word onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }} noValidate>
      <div className="field">
        <label htmlFor="aw-word">{t('vocab.fWord')}</label>
        <input id="aw-word" ref={wordInput} className="input" value={word} maxLength={WORD_MAX} autoComplete="off" autoCapitalize="none" spellCheck={false} autoFocus onChange={(e) => (setWord(e.target.value), setNote(null))} />
      </div>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <div className="field" style={{ flex: '1 1 160px' }}>
          <label htmlFor="aw-pos">{t('vocab.fPos')}</label>
          <select id="aw-pos" className="input" value={pos} onChange={(e) => (setPos(e.target.value), setNote(null))}>
            <option value="">{t('vocab.posPick')}</option>
            {POS_LIST.map((p) => <option key={p} value={p}>{t(`pos.${p}` as Key)}</option>)}
          </select>
        </div>
        <div className="field" style={{ flex: '1 1 120px' }}>
          <label htmlFor="aw-level">{t('vocab.fLevel')}</label>
          <select id="aw-level" className="input" value={level || defaultLevel} onChange={(e) => setLevel(e.target.value as Level)}>
            {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor="aw-meaning">{t('vocab.fMeaning')}</label>
        <input id="aw-meaning" className="input" value={meaning} maxLength={300} onChange={(e) => setMeaning(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="aw-example">{t('vocab.fExample')}</label>
        <input id="aw-example" className="input" value={example} maxLength={300} onChange={(e) => setExample(e.target.value)} />
      </div>
      {imagesEnabled && (
        <div className="field" data-picture-field>
          <label>{t('vocab.fImage')}</label>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            {picture && <img data-picture-preview src={picture.preview} alt="" width={56} height={56} style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 12 }} />}
            <PictureButton busy={uploading} onFile={choosePicture}><i className="ph ph-image" />{t(picture ? 'vocab.imageChange' : 'vocab.imageChoose')}</PictureButton>
            {picture && !uploading && <button type="button" className="btn btn-ghost" data-picture-remove onClick={() => setPicture(null)}>{t('vocab.imageRemove')}</button>}
            {uploading && <span role="status" style={{ fontSize: 13, color: 'var(--color-neutral-400)' }}>{t('vocab.imageUploading')}</span>}
          </div>
        </div>
      )}
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="submit" className="btn btn-primary" disabled={busy || uploading || !normalizeWord(word)}><i className="ph ph-plus" />{t('vocab.addBtn')}</button>
        {note && <div role={note.kind === 'error' ? 'alert' : 'status'} data-note={note.kind} style={{ fontSize: 13, color: note.kind === 'error' ? 'var(--color-danger)' : 'var(--color-accent-300)' }}>{note.text}</div>}
      </div>
    </form>
  )
}

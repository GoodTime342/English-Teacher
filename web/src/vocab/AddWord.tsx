import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Backend } from '../backend'
import { useI18n, type Key } from '../i18n'
import Req, { RequiredNote } from '../ui/Req'
import { nextIndex, splitMatch } from './dictionary'
import { imageProblem, resizeImage } from '../pictures/image'
import PictureButton from '../pictures/PictureButton'
import { IMAGE_ERRORS } from '../pictures/imageErrors'
import { meaningOf } from './meaning'
import { LEVELS, type DictionaryWord, type Level } from '../types'
import { useDictionarySearch } from './useDictionary'
import { POS_LIST, WORD_MAX, apiErrorCode, checkWord, normalizeWord } from './wordForm'
import { levelText, levelTitle } from './levelText'
import { isMascot } from '../profile/mascots'

const API_ERRORS: Record<string, Key> = { word_invalid: 'vocab.errLetters', pos_invalid: 'vocab.errPos', level_invalid: 'vocab.errGeneric', already_in_list: 'vocab.errDup', too_many_words: 'vocab.errLimit', image_invalid: 'vocab.errImage', image_too_big: 'vocab.errImageBig', images_disabled: 'vocab.errImagesOff' }
const PROBLEMS: Record<string, Key> = { empty: 'vocab.errEmpty', long: 'vocab.errLong', letters: 'vocab.errLetters' }

type Note = { kind: 'ok' | 'error'; text: string }
type Picture = { imageKey: string; preview: string } // imageKey is the name the picture has in storage

/** One word of the learner's own: the word, its part of speech and level, and optionally a meaning, an example and a picture. */
export default function AddWord({ backend, defaultLevel, imagesEnabled, pictureSearch, initialWord, buddy, onAdded }: { backend: Backend; defaultLevel: Level; imagesEnabled: boolean; pictureSearch: boolean; initialWord?: string; buddy?: string; onAdded: () => void }) {
  const { t } = useI18n()
  // the study buddy the learner keeps (Pip, Olu...) writes the meaning; without one it is "the AI"
  const buddyName = isMascot(buddy) ? t(`mascot.${buddy}.n` as Key).split(' ')[0] : ''
  const [word, setWord] = useState(initialWord ?? '')
  const [focused, setFocused] = useState(false)
  const [dismissed, setDismissed] = useState(false) // Escape closes the suggestions until the next key
  const [active, setActive] = useState(-1)
  const [pos, setPos] = useState('')
  const [level, setLevel] = useState<Level | ''>('') // empty until the learner picks one: then it is the learner's own level
  const [meaning, setMeaning] = useState('')
  const [example, setExample] = useState('')
  const [picture, setPicture] = useState<Picture | null>(null)
  const [uploading, setUploading] = useState(false)
  const [autoFind, setAutoFind] = useState(true) // look for a picture on the web for a word added without one
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<Note | null>(null)
  const [suggesting, setSuggesting] = useState(false) // the AI is writing the meaning
  const wordInput = useRef<HTMLInputElement>(null)

  // While typing, the app dictionary suggests words that start with it: picking one puts that word on the learner's own list.
  const dict = useDictionarySearch(backend, word, { limit: 6, minChars: 2 })
  const open = focused && !dismissed && dict.items.length > 0

  async function addSuggestion(w: DictionaryWord) {
    if (w.in_my_list) return
    setNote(null)
    try {
      await backend.addDictionaryWord(w.id)
      dict.markAdded(w.id)
      setNote({ kind: 'ok', text: t('dict.added', { word: w.word }) })
      setWord('')
      setActive(-1)
      onAdded()
      wordInput.current?.focus()
    } catch {
      setNote({ kind: 'error', text: t('vocab.errGeneric') })
    }
  }

  function onWordKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') return setDismissed(true)
    if (!open) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => nextIndex(i, dict.items.length, e.key as 'ArrowDown' | 'ArrowUp'))
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault() // choosing a suggestion, not submitting the form
      addSuggestion(dict.items[active])
    }
  }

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

  async function findPicture(id: number, name: string) {
    setNote({ kind: 'ok', text: t('pic.looking', { word: name }) })
    try {
      await backend.autoPicture(id)
      setNote({ kind: 'ok', text: t('pic.found', { word: name }) })
      onAdded() // the list now has the picture
    } catch {
      setNote({ kind: 'error', text: t('pic.notFound', { word: name }) })
    }
  }

  /** The AI writes the part of speech, the Vietnamese meaning and an example for a word the dictionary lacks. It only fills what is still
   *  empty (the learner's own text stays), and says so: they can change it. `quiet`: on adding, with no messages (the form is going). */
  async function suggest(quiet = false): Promise<{ pos: string; meaning: string; example: string } | null> {
    if (checkWord(word)) return null
    if (!quiet) { setSuggesting(true); setNote({ kind: 'ok', text: buddyName ? t('ai.writingBuddy', { name: buddyName }) : t('ai.writing') }) }
    try {
      const r = await backend.suggestWord(normalizeWord(word))
      if (!r.meaning && !r.pos) { if (!quiet) setNote({ kind: 'error', text: t('ai.unknown') }); return null }
      setPos((p) => p || r.pos)
      setMeaning((m) => m || r.meaning)
      setExample((x) => x || r.example)
      if (!quiet) setNote({ kind: 'ok', text: buddyName ? t('ai.filledBuddy', { name: buddyName }) : t('ai.filled') })
      return r
    } catch (err) {
      if (!quiet) setNote({ kind: 'error', text: t(apiErrorCode(err) === 'ai_off' ? 'ai.off' : apiErrorCode(err) === 'rate_limited' ? 'ai.rate' : 'ai.failed') })
      return null
    } finally {
      if (!quiet) setSuggesting(false)
    }
  }
  // a word the dictionary lacks, brought here from the lookup: the AI writes its meaning at once
  useEffect(() => {
    if (initialWord && !checkWord(initialWord)) void suggest()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialWord])

  async function submit(e: FormEvent) {
    e.preventDefault()
    const problem = checkWord(word)
    if (problem) return setNote({ kind: 'error', text: t(PROBLEMS[problem]) })
    let [p, m, ex] = [pos, meaning, example]
    if (!m.trim() || !p) { // adding with the meaning or the part of speech empty: the AI fills them in
      setBusy(true)
      const r = await suggest(true)
      if (r) [p, m, ex] = [p || r.pos, m || r.meaning, ex || r.example]
    }
    if (!p) { setBusy(false); return setNote({ kind: 'error', text: t('vocab.errPos') }) }
    setBusy(true)
    try {
      const r = await backend.createWord({ word, pos: p, level: level || defaultLevel, definition: m, example: ex, image_key: picture ? picture.imageKey : undefined })
      setNote({ kind: 'ok', text: t(r.existing ? 'vocab.addedShared' : 'vocab.added', { word: r.word.word }) })
      setWord('')
      setMeaning('')
      setExample('')
      const hadPicture = !!picture
      setPicture(null) // the picture belongs to the word just added
      onAdded()
      if (pictureSearch && autoFind && !hadPicture && !r.word.image) findPicture(r.word.id, r.word.word) // in the background: the form stays usable
      wordInput.current?.focus() // the part of speech and level stay, since a batch of words is often alike
    } catch (err) {
      setNote({ kind: 'error', text: t(API_ERRORS[apiErrorCode(err) ?? ''] ?? 'vocab.errGeneric') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form data-add-word onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }} noValidate>
      <div className="field" style={{ position: 'relative' }}>
        <label htmlFor="aw-word">{t('vocab.fWord')}<Req /></label>
        <input
          id="aw-word" aria-required="true" ref={wordInput} className="input" value={word} maxLength={WORD_MAX} autoComplete="off" autoCapitalize="none" spellCheck={false} autoFocus
          role="combobox" aria-expanded={open} aria-controls="aw-suggest" aria-autocomplete="list" aria-activedescendant={open && active >= 0 ? `aw-opt-${active}` : undefined}
          onChange={(e) => (setWord(e.target.value), setNote(null), setDismissed(false), setActive(-1))}
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onKeyDown={onWordKey}
        />
        {open && (
          <ul id="aw-suggest" role="listbox" aria-label={t('dict.suggest')} data-suggest className="card elev-md" style={{ position: 'absolute', left: 0, right: 0, top: '100%', marginTop: 4, zIndex: 10, listStyle: 'none', padding: 6, gap: 0, maxHeight: 320, overflowY: 'auto' }}>
            <li role="presentation" className="card-kicker" style={{ padding: '4px 8px' }}>{t('dict.suggest')}</li>
            {dict.items.map((w, i) => {
              const [typed, rest] = splitMatch(w.word, word)
              return (
                <li
                  key={w.id} id={`aw-opt-${i}`} role="option" aria-selected={i === active} aria-disabled={w.in_my_list} data-suggest-option={`${w.word}|${w.pos}`}
                  onMouseDown={(e) => e.preventDefault()} onClick={() => addSuggestion(w)} onMouseEnter={() => setActive(i)}
                  style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px', borderRadius: 12, cursor: w.in_my_list ? 'default' : 'pointer', opacity: w.in_my_list ? 0.6 : 1, background: i === active ? 'color-mix(in srgb, var(--color-accent) 14%, transparent)' : 'transparent' }}
                >
                  {w.image && <img src={w.image} alt="" loading="lazy" referrerPolicy="no-referrer" width={28} height={28} style={{ width: 28, height: 28, objectFit: 'contain', background: '#fff', borderRadius: 6, flexShrink: 0 }} />}
                  <span style={{ minWidth: 0, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    <b style={{ fontWeight: 600 }}>{typed}</b>{rest} <i style={{ fontSize: 12, color: 'var(--color-neutral-400)' }}>{(POS_LIST as readonly string[]).includes(w.pos) ? t(`pos.${w.pos}` as Key) : w.pos}</i>
                    {meaningOf(w) && <span style={{ fontSize: 12, color: 'var(--color-neutral-400)' }}> · {meaningOf(w)}</span>}
                  </span>
                  {w.level && <span className="tag tag-neutral" title={levelTitle(w, t('level.estimated'), t('level.estimatedAi'))}>{levelText(w)}</span>}
                  {w.in_my_list ? <span style={{ fontSize: 12, color: 'var(--color-neutral-400)', whiteSpace: 'nowrap' }}><i className="ph ph-check" /> {t('dict.inList')}</span> : <i className="ph ph-plus" aria-hidden />}
                </li>
              )
            })}
            <li role="presentation" style={{ padding: '6px 8px', fontSize: 12, color: 'var(--color-neutral-400)' }}>{t('dict.suggestHint')}</li>
          </ul>
        )}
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
        <label htmlFor="aw-meaning" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>{t('vocab.fMeaning')}
          <button type="button" className="btn btn-ghost" data-ai-fill disabled={suggesting || !!checkWord(word)} onClick={() => void suggest()} style={{ padding: '2px 10px', fontSize: 12 }}><i className="ph ph-sparkle" />{suggesting ? (buddyName ? t('ai.writingBuddy', { name: buddyName }) : t('ai.writing')) : buddyName ? t('ai.fillBuddy', { name: buddyName }) : t('ai.fill')}</button>
        </label>
        <input id="aw-meaning" className="input" value={meaning} maxLength={300} onChange={(e) => setMeaning(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="aw-example">{t('vocab.fExample')}</label>
        <input id="aw-example" className="input" value={example} maxLength={300} onChange={(e) => setExample(e.target.value)} />
      </div>
      {pictureSearch && (
        <label data-auto-find style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
          <input type="checkbox" checked={autoFind} onChange={(e) => setAutoFind(e.target.checked)} />
          {t('pic.auto')}
        </label>
      )}
      {imagesEnabled && (
        <div className="field" data-picture-field>
          <label>{t('vocab.fImage')}</label>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            {picture && <img data-picture-preview src={picture.preview} alt="" width={56} height={56} style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 12 }} />}
            <PictureButton busy={uploading} onFile={choosePicture}><i className="ph ph-image" />{t(picture ? 'vocab.imageChange' : 'vocab.imageChoose')}</PictureButton>
            {picture && !uploading && <button type="button" className="btn btn-ghost" data-picture-remove onClick={() => setPicture(null)}>{t('vocab.imageRemove')}</button>}
            {uploading && <span role="status" style={{ fontSize: 13, color: 'var(--color-neutral-400)' }}>{t('vocab.imageUploading')}</span>}
          </div>
          <div className="card-meta">{t('upload.hint')}</div>
        </div>
      )}
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <RequiredNote />
        <button type="submit" className="btn btn-primary" disabled={busy || uploading || !normalizeWord(word)}><i className="ph ph-plus" />{t('vocab.addBtn')}</button>
        {note && <div role={note.kind === 'error' ? 'alert' : 'status'} data-note={note.kind} style={{ fontSize: 13, color: note.kind === 'error' ? 'var(--color-danger)' : 'var(--color-accent-300)' }}>{note.text}</div>}
      </div>
    </form>
  )
}

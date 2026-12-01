import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNow } from '../ui/hooks'
import type { Backend } from '../backend'
import { formsMap, pieces, shortAgo } from './highlight'
import { useI18n, type Key } from '../i18n'
import { englishUnder, meaningOf } from '../vocab/meaning'
import Modal from '../ui/Modal'
import LookupOnSelect from '../vocab/LookupOnSelect'
import AddMeaning from '../vocab/AddMeaning'
import { addProblem } from '../vocab/addProblem'
import type { AddChoice } from '../vocab/addChoice'
import PronounceButtons from '../audio/PronounceButtons'
import Segmented from '../ui/Segmented'
import type { NewsArticle, NewsWord } from '../types'
import { POS_LIST, apiErrorCode } from '../vocab/wordForm'

type Mode = 'en' | 'both' | 'vi'

/** One article, to read in English, side by side with the Vietnamese, or in Vietnamese. The words worth adding are marked in the text
 *  (tap one for its meaning) and listed beside it. The Vietnamese is made by the AI the first time it is wanted and then kept. */
export default function NewsReader({ backend, id, onBack, onAddOwn }: { backend: Backend; id: number; onBack: () => void; onAddOwn: (word: string) => void }) {
  const { t, locale } = useI18n()
  const [a, setA] = useState<NewsArticle | null>(null)
  const now = useNow()
  const [failed, setFailed] = useState(false)
  const [mode, setMode] = useState<Mode>('en')
  const [asked, setAsked] = useState(false) // a translation was asked for in this visit
  const [ownError, setError] = useState('') // what went wrong with something the learner did here
  const [word, setWord] = useState<NewsWord | null>(null)
  const [added, setAdded] = useState<Set<number>>(new Set())
  const [dialog, setDialog] = useState<NewsWord | null>(null) // the add box for the word tapped
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState<Key | null>(null)

  const load = useCallback(() => backend.newsArticle(id).then((x) => (setA(x), x), () => (setFailed(true), null)), [backend, id])
  useEffect(() => { load().then((x) => x && setMode(x.translation ? 'both' : 'en')) }, [load])

  // while the Vietnamese is being made, look again every few seconds
  useEffect(() => {
    if (!a || a.translation || !a.translating) return
    const every = window.setInterval(() => load(), 2500)
    return () => window.clearInterval(every)
  }, [a, load])
  // the server could not translate it: said once the learner has asked for the translation in this visit
  const error = ownError || (a?.translation_error && asked ? t('news.errTranslate') : '')

  const forms = useMemo(() => formsMap(a?.suggested ?? []), [a])
  const byId = useMemo(() => new Map((a?.suggested ?? []).map((w) => [w.id, w])), [a])
  const pos = (p: string) => ((POS_LIST as readonly string[]).includes(p) ? t(`pos.${p}` as Key) : p)

  async function translate() {
    setAsked(true)
    setError('')
    try {
      await backend.newsTranslate(id)
      await load()
    } catch (e) {
      const m = String((e as Error).message)
      setError(t(m.includes('ai_off') ? 'news.errOff' : m.includes('rate_limited') ? 'news.errRate' : 'news.errTranslate'))
    }
  }
  const choose = (m: Mode) => {
    setMode(m)
    if (m !== 'en' && a && !a.translation && !a.translating) void translate()
  }

  async function add(w: NewsWord) {
    try {
      await backend.addDictionaryWord(w.id)
      setAdded((s) => new Set(s).add(w.id))
    } catch {
      setError(t('vocab.errGeneric'))
    }
  }
  /** Save what the learner chose in the add box (meanings to keep, own wording, level, picture), as in the dictionary. */
  async function save(choice: AddChoice) {
    if (!dialog) return
    setBusy(true)
    setSaveError(null)
    try {
      await backend.addDictionaryWord(dialog.id, choice)
      setAdded((s) => new Set(s).add(dialog.id))
      setDialog(null)
    } catch (err) {
      setSaveError(addProblem(apiErrorCode(err)))
    } finally {
      setBusy(false)
    }
  }
  const addAll = async () => { for (const w of a?.suggested ?? []) if (!w.in_my_list && !added.has(w.id)) await add(w) }

  if (failed) return <div><button className="btn btn-ghost" onClick={onBack}><i className="ph ph-arrow-left" />{t('news.back')}</button><p role="alert" style={{ color: 'var(--color-danger)' }}>{t('news.failed')}</p></div>
  if (!a) return <p style={{ color: 'var(--color-neutral-400)' }}>{t('common.loading')}</p>

  const tr = a.translation
  const waiting = mode !== 'en' && !tr
  const mark = (text: string) =>
    pieces(text, forms).map((p, i) => p.id === undefined ? <span key={i}>{p.text}</span> : (
      <button key={i} type="button" data-mark={p.id} onClick={() => setWord(byId.get(p.id!) ?? null)} className={`news-mark${added.has(p.id) || byId.get(p.id)?.in_my_list ? ' done' : ''}`}>{p.text}</button>
    ))
  const brief = a.kind === 'brief' && !a.has_body // only the headline and summary: the rest is at the paper
  const en = brief ? [a.summary] : a.paragraphs
  const vi = brief ? (tr ? [tr.summary] : []) : (tr?.paragraphs ?? [])
  const title = (mode === 'vi' && tr ? tr.title : a.title)
  const left = a.suggested.filter((w) => !w.in_my_list && !added.has(w.id)).length

  return (
    <LookupOnSelect backend={backend} onAddOwn={onAddOwn} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
    <div data-reader style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <button className="btn btn-ghost" data-reader-back onClick={onBack}><i className="ph ph-arrow-left" />{t('news.back')}</button>
        <Segmented label={t('news.mode')} value={mode} onChange={choose} options={[{ value: 'en', label: t('news.modeEn') }, { value: 'both', label: t('news.modeBoth') }, { value: 'vi', label: t('news.modeVi') }]} />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 760 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="tag tag-neutral" data-reader-level>{a.level}</span>
          <span className="card-meta" data-reader-minutes>{t('news.min', { n: a.minutes })} · {t('news.words', { n: a.words })}</span>
          <span className="card-meta">{a.source_name} · {shortAgo(a.published_at, now, locale)}</span>
        </div>
        <h1 data-reader-title style={{ margin: 0, fontSize: 30, lineHeight: 1.2 }}>{title}</h1>
        {mode === 'both' && tr && <div data-reader-title-vi style={{ fontSize: 18, color: 'var(--color-accent-300)' }}>{tr.title}</div>}
      </div>

      {a.image && !brief && <img src={a.image} alt="" referrerPolicy="no-referrer" style={{ maxWidth: 760, width: '100%', maxHeight: 340, objectFit: 'cover', borderRadius: 16 }} />}
      {a.suggested.length > 0 && (
        <div data-reader-hint className="card-meta" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span>{t('news.hint', { n: a.suggested.length })}</span>
          {left > 1 && <button className="btn btn-ghost" data-add-all onClick={addAll} style={{ padding: '2px 10px' }}>{t('news.addAll', { n: left })}</button>}
        </div>
      )}
      <div data-reader-select-hint className="card-meta">{t('sel.hint')}</div>
      {waiting && <div data-reader-wait role="status" className="card-meta">{error || (a.translating ? t('news.translating') : t('news.needTranslation'))}</div>}
      {error && !waiting && <div role="alert" style={{ color: 'var(--color-danger)', fontSize: 13 }}>{error}</div>}

      <div>
        <div data-reader-body style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: mode === 'both' ? 1000 : 720 }}>
          {en.map((p, i) => (
            <div key={i} data-para={i} className={mode === 'both' ? 'news-pair' : undefined} style={{ display: mode === 'both' ? undefined : 'block' }}>
              {mode !== 'vi' && <p data-para-en style={{ margin: 0, fontSize: 17, lineHeight: 1.65 }}>{mark(p)}</p>}
              {mode !== 'en' && vi[i] && <p data-para-vi style={{ margin: 0, fontSize: mode === 'both' ? 16 : 17, lineHeight: 1.65, color: mode === 'both' ? 'var(--color-accent-300)' : undefined }}>{vi[i]}</p>}
            </div>
          ))}
          {brief && (
            <div className="card" data-reader-brief style={{ padding: 14, gap: 8, border: '1px solid var(--color-divider)' }}>
              <div style={{ fontSize: 14 }}>{t('news.briefNote', { source: a.source_name })}{a.can_read_full ? ` ${t('news.cannotRead')}` : ''}</div>
              <a className="btn btn-secondary" data-reader-original href={a.url} target="_blank" rel="noopener noreferrer" style={{ alignSelf: 'flex-start' }}><i className="ph ph-arrow-square-out" />{t('news.readOriginal', { source: a.source_name })}</a>
            </div>
          )}
          <div className="card-meta" data-reader-credit style={{ fontSize: 12, lineHeight: 1.5 }}>
            {brief ? null : <>{t('news.credit', { source: a.source_name })}{a.author ? ` · ${a.author}` : ''} · </>}
            {a.kind === 'brief' ? (brief ? null : t('news.privateCopy')) : a.license_url ? <a href={a.license_url} target="_blank" rel="noopener noreferrer">{a.license}</a> : a.license}
            {brief ? null : <> · <a href={a.url} target="_blank" rel="noopener noreferrer">{t('news.original')}</a></>}
          </div>
        </div>
      </div>

      {word && (
        <Modal title={word.word} onClose={() => setWord(null)} width={420}>
          <div data-word-pop style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}><span style={{ fontSize: 12, fontStyle: 'italic', color: 'var(--color-neutral-400)' }}>{pos(word.pos)}</span><span className="tag tag-neutral">{word.level}</span><PronounceButtons word={word.word} /></div>
            {meaningOf(word) && <div style={{ fontSize: 15 }}>{meaningOf(word)}</div>}
            {englishUnder(word) && <div style={{ fontSize: 12, color: 'var(--color-neutral-400)' }}>{englishUnder(word)}</div>}
            {word.example && <div style={{ fontSize: 13, color: 'var(--color-accent-300)' }}>“{word.example}”</div>}
            {word.in_my_list || added.has(word.id) ? <span className="tag tag-neutral" style={{ alignSelf: 'flex-start' }}><i className="ph ph-check" style={{ marginRight: 4 }} />{t('dict.inList')}</span> : <button className="btn btn-primary" data-pop-add onClick={() => (setSaveError(null), setDialog(word))} style={{ alignSelf: 'flex-start' }}><i className="ph ph-plus" />{t('dict.add')}</button>}
          </div>
        </Modal>
      )}
      {dialog && <AddMeaning key={dialog.id} backend={backend} entry={dialog} busy={busy} error={saveError} onSave={save} onClose={() => setDialog(null)} />}
    </div>
    </LookupOnSelect>
  )
}

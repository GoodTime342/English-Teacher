import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import type { Backend } from '../backend'
import { useI18n, type Key } from '../i18n'
import type { AdminTeacherVoice, AdminTeacherVoices } from '../types'

/** The type the server expects, from the browser's own or, when it gives none (some do for .flac or .m4a), from the file's extension. */
const BY_EXT: Record<string, string> = { wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', flac: 'audio/flac', ogg: 'audio/ogg' }
const ACCEPT = 'audio/*,.wav,.mp3,.m4a,.flac,.ogg'
const ext = (name: string) => name.toLowerCase().split('.').pop() ?? ''
const stem = (name: string) => name.toLowerCase().replace(/\.[^.]+$/, '').trim()
function typed(file: File): Blob {
  const type = BY_EXT[ext(file.name)] ?? file.type
  return type === file.type ? file : new Blob([file], { type })
}

const REASON: Record<string, Key> = {
  clip_type: 'adm.voiceErrType', clip_too_small: 'adm.voiceErrSmall', clip_too_large: 'adm.voiceErrLarge', clip_unreadable: 'adm.voiceErrUnreadable',
  clip_length: 'adm.voiceErrLength', storage_off: 'adm.voiceErrStorage', unreachable: 'adm.voiceErrAsleep', voice_not_set_up: 'adm.voiceErrNotSetUp',
}
const reasonOf = (e: unknown) => /"detail":"([^"]+)"/.exec(String(e instanceof Error ? e.message : e))?.[1] ?? ''

const SOURCE: Record<AdminTeacherVoice['source'], { key: Key; tag: string }> = {
  own: { key: 'adm.voiceOwn', tag: 'tag-accent' }, default: { key: 'adm.voiceDefault', tag: 'tag-neutral' }, none: { key: 'adm.voiceNone', tag: 'tag-neutral' },
}

/** The teachers' voices: each teacher's reference clip for the voice-cloning service, uploaded here to the bucket and recorded on the teacher.
 *  A change applies at once (no deploy). Many clips can be sent at once when each file is named by a teacher's id (lan.wav, minh.mp3...). */
export default function TeacherVoices({ backend }: { backend: Backend }) {
  const { t, locale } = useI18n()
  const [data, setData] = useState<AdminTeacherVoices | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState<string | null>(null) // the teacher being uploaded, removed or tried
  const [playing, setPlaying] = useState<string | null>(null) // `clip:<id>` or `try:<id>`
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const [texts, setTexts] = useState<Record<string, string>>({})
  const audio = useRef<HTMLAudioElement | null>(null)

  const load = useCallback(() => backend.adminTeacherVoices().then((d) => (setData(d), setFailed(false)), () => setFailed(true)), [backend])
  useEffect(() => { void load() }, [load])
  useEffect(() => () => audio.current?.pause(), [])

  const fail = (e: unknown) => {
    const r = reasonOf(e)
    setNote({ ok: false, text: REASON[r] ? t(REASON[r]) : t('adm.voiceErrOther', { code: r || String(e).slice(0, 60) }) })
  }
  const replace = (row: AdminTeacherVoice) => setData((d) => d && { ...d, items: d.items.map((x) => (x.id === row.id ? row : x)) })

  function stop() {
    audio.current?.pause()
    audio.current = null
    setPlaying(null)
  }
  async function play(tag: string, get: () => Promise<Blob>) {
    if (playing === tag) return stop()
    stop()
    setPlaying(tag)
    try {
      const url = URL.createObjectURL(await get())
      const a = new Audio(url)
      const end = () => { URL.revokeObjectURL(url); setPlaying((p) => (p === tag ? null : p)) }
      a.onended = end
      a.onerror = end
      audio.current = a
      await a.play()
    } catch (e) {
      setPlaying(null)
      fail(e)
    }
  }

  async function upload(row: AdminTeacherVoice, e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(row.id)
    setNote(null)
    try {
      replace(await backend.adminSetTeacherVoice(row.id, typed(file), texts[row.id] ?? ''))
      setNote({ ok: true, text: t('adm.voiceSaved', { name: row.name }) })
    } catch (err) {
      fail(err)
    } finally {
      setBusy(null)
    }
  }

  async function uploadMany(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (!data || files.length === 0) return
    const ids = new Set(data.items.map((x) => x.id))
    const unknown = files.filter((f) => !ids.has(stem(f.name))).map((f) => f.name)
    let done = 0
    const failedNames: string[] = []
    setNote(null)
    for (const f of files.filter((f) => ids.has(stem(f.name)))) {
      setBusy(stem(f.name))
      try {
        replace(await backend.adminSetTeacherVoice(stem(f.name), typed(f), ''))
        done++
      } catch (err) {
        failedNames.push(`${f.name} (${reasonOf(err) || 'error'})`)
      }
    }
    setBusy(null)
    const parts = [t('adm.voiceManyDone', { n: done })]
    if (failedNames.length) parts.push(t('adm.voiceManyFailed', { names: failedNames.join(', ') }))
    if (unknown.length) parts.push(t('adm.voiceManyUnknown', { names: unknown.join(', ') }))
    setNote({ ok: failedNames.length === 0 && unknown.length === 0, text: parts.join(' ') })
  }

  async function remove(row: AdminTeacherVoice) {
    if (!window.confirm(t('adm.voiceConfirmRemove', { name: row.name }))) return
    setBusy(row.id)
    try {
      replace(await backend.adminClearTeacherVoice(row.id))
    } catch (err) {
      fail(err)
    } finally {
      setBusy(null)
    }
  }

  async function tryIt(row: AdminTeacherVoice) {
    setNote(null)
    setBusy(row.id)
    await play(`try:${row.id}`, () => backend.adminTryTeacherVoice(row.id))
    setBusy(null)
  }

  if (failed) return <p role="alert" style={{ color: 'var(--color-danger)' }}>{t('adm.failed')}</p>
  if (!data) return <p className="card-meta">{t('common.loading')}</p>
  const own = data.items.filter((x) => x.source === 'own').length
  return (
    <div data-admin-voices style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="card-meta">{t('adm.voiceIntro')}</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <span className={`tag ${data.service ? 'tag-accent' : 'tag-neutral'}`} data-voice-service={data.service}>{t(data.service ? 'adm.voiceServiceOn' : 'adm.voiceServiceOff')}</span>
        <span className={`tag ${data.storage ? 'tag-accent' : 'tag-neutral'}`} data-voice-storage={data.storage}>{t(data.storage ? 'adm.voiceStorageOn' : 'adm.voiceStorageOff')}</span>
        <span className="tag tag-neutral">{t(data.default_voice ? 'adm.voiceDefaultOn' : 'adm.voiceDefaultOff')}</span>
        <span className="tag tag-neutral">{t('adm.voiceCount', { n: own, total: data.items.length })}</span>
      </div>
      {!data.storage && <p role="alert" style={{ margin: 0, color: 'var(--color-danger)' }}>{t('adm.voiceNeedStorage')}</p>}
      {data.storage && (
        <label className="btn btn-secondary" style={{ alignSelf: 'flex-start', cursor: busy ? 'wait' : 'pointer' }}>
          <i className="ph ph-upload-simple" />{t('adm.voiceUploadMany')}
          <input type="file" accept={ACCEPT} multiple hidden disabled={!!busy} onChange={uploadMany} data-voice-many />
        </label>
      )}
      {note && <p role={note.ok ? 'status' : 'alert'} style={{ margin: 0, color: note.ok ? 'var(--color-accent)' : 'var(--color-danger)' }}>{note.text}</p>}
      {data.items.length === 0 && <p className="card-meta" data-admin-empty>{t('adm.voiceNoTeachers')}</p>}
      {data.items.map((row) => {
        const src = SOURCE[row.source]
        const working = busy === row.id
        return (
          <article key={row.id} className="card" data-voice-teacher={row.id} data-source={row.source} style={{ padding: 14, gap: 8 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <strong>{row.name}</strong>
              <span className="card-meta">{row.id} · {row.gender} · {row.age_band}</span>
              {row.status !== 'published' && <span className="tag tag-neutral">{row.status}</span>}
              <span className={`tag ${src.tag}`} style={{ marginLeft: 'auto' }}>{t(src.key)}</span>
            </div>
            {row.description_vi && <div className="card-meta">{row.description_vi}</div>}
            {row.clip && (
              <div className="card-meta">
                {t('adm.voiceClipInfo', { kb: Math.round(row.clip.size / 1000), at: new Date(row.clip.updated_at).toLocaleString(locale) })}
                {row.clip.text ? ` · “${row.clip.text}”` : ''}
              </div>
            )}
            {data.storage && (
              <input className="input" type="text" maxLength={1000} placeholder={t('adm.voiceTextPlaceholder')} value={texts[row.id] ?? ''} onChange={(e) => setTexts((x) => ({ ...x, [row.id]: e.target.value }))} aria-label={t('adm.voiceTextPlaceholder')} />
            )}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              {data.storage && (
                <label className="btn btn-secondary" style={{ cursor: busy ? 'wait' : 'pointer' }}>
                  <i className="ph ph-upload-simple" />{t(row.clip ? 'adm.voiceReplace' : 'adm.voiceUpload')}
                  <input type="file" accept={ACCEPT} hidden disabled={!!busy} onChange={(e) => upload(row, e)} data-voice-upload={row.id} />
                </label>
              )}
              {row.clip && (
                <button type="button" className="btn btn-ghost" data-voice-clip={row.id} onClick={() => play(`clip:${row.id}`, () => backend.adminTeacherClip(row.id))}>
                  <i className={`ph ${playing === `clip:${row.id}` ? 'ph-stop-circle' : 'ph-play-circle'}`} />{t('adm.voiceListenClip')}
                </button>
              )}
              {data.service && row.source !== 'none' && (
                <button type="button" className="btn btn-ghost" data-voice-try={row.id} disabled={!!busy && !working} onClick={() => (playing === `try:${row.id}` ? stop() : tryIt(row))}>
                  <i className={`ph ${playing === `try:${row.id}` ? 'ph-stop-circle' : 'ph-speaker-high'}`} />{working && playing === `try:${row.id}` ? t('adm.voiceTrying') : t('adm.voiceTry')}
                </button>
              )}
              {row.clip && (
                <button type="button" className="btn btn-ghost" data-voice-remove={row.id} disabled={!!busy} onClick={() => remove(row)} aria-label={t('adm.voiceRemove')}><i className="ph ph-trash" /></button>
              )}
              {working && playing !== `try:${row.id}` && <span className="card-meta">{t('common.loading')}</span>}
            </div>
          </article>
        )
      })}
    </div>
  )
}

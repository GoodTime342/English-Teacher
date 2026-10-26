import { useEffect, useRef, useState, type FormEvent } from 'react'
import Avatar from './Avatar'
import AvatarCrop from './AvatarCrop'
import { IMAGE_ERRORS } from './AddWord'
import { GOALS } from './data'
import { useI18n, type Key } from './i18n'
import { imageProblem, type Crop } from './image'
import Modal from './Modal'
import ProfileLook from './ProfileLook'
import type { Settings, User } from './types'

type Note = { kind: 'ok' | 'error'; text: string }
type Props = { user: User; onSave: (patch: { name: string; goal: string }) => Promise<void>; onAvatar: (file: File | null, crop?: Crop) => Promise<void>; onSetting: (patch: Partial<Pick<Settings, 'mascot' | 'mascot_on' | 'frame'>>) => void }

/** Everything about the learner's own profile, in one pop-up: the picture (click it: look at it closely, change it or take it
 *  off), name, learning goal, and the frame and study buddy. Name and goal are saved with the button; frame and buddy at once. */
export default function ProfileCard({ user, onSave, onAvatar, onSetting }: Props) {
  const { t } = useI18n()
  const [name, setName] = useState(user.name)
  const [goal, setGoal] = useState(user.goal)
  const [busy, setBusy] = useState(false)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [note, setNote] = useState<Note | null>(null)
  const [menu, setMenu] = useState(false) // the choices under the picture
  const [zoom, setZoom] = useState(false) // the picture shown large
  const [picked, setPicked] = useState<File | null>(null) // a chosen photo being placed before it is saved
  const file = useRef<HTMLInputElement>(null)
  const menuBox = useRef<HTMLDivElement>(null)
  const goals: { value: string; label: string }[] = GOALS.map((g) => ({ value: g.t, label: t(`goal.${g.key}.t` as Key) }))
  if (goal && !goals.some((g) => g.value === goal)) goals.unshift({ value: goal, label: goal }) // a goal saved some other way stays selectable
  const tidy = name.split(/\s+/).filter(Boolean).join(' ')
  const changed = tidy !== user.name || goal !== user.goal

  useEffect(() => {
    if (!menu) return
    const away = (e: MouseEvent) => menuBox.current && !menuBox.current.contains(e.target as Node) && setMenu(false)
    window.addEventListener('mousedown', away)
    return () => window.removeEventListener('mousedown', away)
  }, [menu])

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!tidy) return setNote({ kind: 'error', text: t('prof.errName') })
    setBusy(true)
    try {
      await onSave({ name: tidy, goal })
      setName(tidy)
      setNote({ kind: 'ok', text: t('prof.saved') })
    } catch {
      setNote({ kind: 'error', text: t('prof.errSave') })
    } finally {
      setBusy(false)
    }
  }

  async function photo(f: File | null, crop?: Crop) {
    setPhotoBusy(true)
    setNote(null)
    setMenu(false)
    try {
      await onAvatar(f, crop)
    } catch (err) {
      setNote({ kind: 'error', text: t(IMAGE_ERRORS[imageProblem(err)]) })
    } finally {
      setPhotoBusy(false)
    }
  }

  const item = { justifyContent: 'flex-start', width: '100%', gap: 8 } as const

  return (
    <form data-profile onSubmit={save} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
        <div ref={menuBox} style={{ position: 'relative' }}>
          <button type="button" data-avatar-open aria-label={t('prof.photo')} aria-haspopup="menu" aria-expanded={menu} disabled={photoBusy} onClick={() => setMenu((m) => !m)} style={{ border: 0, background: 'none', padding: 0, cursor: 'pointer', borderRadius: '50%', opacity: photoBusy ? 0.5 : 1 }}>
            <Avatar user={user} size={72} frame={user.settings.frame} />
          </button>
          {menu && (
            <div className="card elev-md" role="menu" data-avatar-menu style={{ position: 'absolute', top: 80, left: 0, zIndex: 5, padding: 6, gap: 2, width: 190 }}>
              {user.avatar && <button type="button" role="menuitem" className="btn btn-ghost" data-avatar-view style={item} onClick={() => (setMenu(false), setZoom(true))}><i className="ph ph-magnifying-glass-plus" />{t('prof.view')}</button>}
              {user.avatars_enabled ? (
                <>
                  <button type="button" role="menuitem" className="btn btn-ghost" data-avatar-change style={item} onClick={() => file.current?.click()}><i className="ph ph-camera" />{t(user.avatar ? 'prof.change' : 'prof.choose')}</button>
                  {user.avatar && <button type="button" role="menuitem" className="btn btn-ghost" data-avatar-remove style={item} onClick={() => photo(null)}><i className="ph ph-trash" />{t('prof.remove')}</button>}
                </>
              ) : (
                <span data-no-photo style={{ fontSize: 12, color: 'var(--color-neutral-400)', padding: '6px 10px' }}>{t('prof.noPhoto')}</span>
              )}
            </div>
          )}
          {user.avatars_enabled && (
            <input ref={file} data-picture-input type="file" accept="image/*" aria-label={t(user.avatar ? 'prof.change' : 'prof.choose')} disabled={photoBusy} tabIndex={-1} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { setMenu(false); setPicked(f) } }} style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }} />
          )}
        </div>
        <div className="card-meta" style={{ maxWidth: 300 }}>{t('prof.photoHint')}</div>
      </div>
      {picked && <AvatarCrop file={picked} busy={photoBusy} onCancel={() => setPicked(null)} onSave={(crop) => photo(picked, crop).then(() => setPicked(null))} />}
      {zoom && user.avatar && (
        <Modal title={t('prof.photo')} onClose={() => setZoom(false)} width={460}>
          <img data-avatar-large src={user.avatar} alt="" referrerPolicy="no-referrer" style={{ width: '100%', maxHeight: '60vh', objectFit: 'contain', borderRadius: 16, background: '#fff' }} />
        </Modal>
      )}
      <div className="field">
        <label htmlFor="pf-name">{t('prof.name')}</label>
        <input id="pf-name" className="input" value={name} maxLength={80} autoComplete="name" onChange={(e) => (setName(e.target.value), setNote(null))} />
      </div>
      <div className="field">
        <label htmlFor="pf-goal">{t('prof.goal')}</label>
        <select id="pf-goal" className="input" value={goal} onChange={(e) => (setGoal(e.target.value), setNote(null))}>
          {!goal && <option value="">{t('vocab.posPick')}</option>}
          {goals.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
        </select>
      </div>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="submit" className="btn btn-primary" disabled={busy || !changed}>{t('prof.save')}</button>
        {note && <div role={note.kind === 'error' ? 'alert' : 'status'} data-profile-note={note.kind} style={{ fontSize: 13, color: note.kind === 'error' ? 'var(--color-danger)' : 'var(--color-accent-300)' }}>{note.text}</div>}
      </div>
      <div className="card-meta" data-device-note>{t(user.account ? 'prof.accountNote' : 'prof.deviceNote')}</div>
      <div style={{ borderTop: '1px solid var(--color-divider)', paddingTop: 16 }}>
        <div style={{ fontSize: 15, fontWeight: 500, marginBottom: 12 }}>{t('look.title')}</div>
        <ProfileLook user={user} onSetting={onSetting} />
      </div>
    </form>
  )
}

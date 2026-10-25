import { useState, type FormEvent } from 'react'
import Avatar from './Avatar'
import { IMAGE_ERRORS } from './AddWord'
import { GOALS } from './data'
import { useI18n, type Key } from './i18n'
import { imageProblem } from './image'
import Modal from './Modal'
import PictureButton from './PictureButton'
import ProfileLook from './ProfileLook'
import type { Settings, User } from './types'

type Note = { kind: 'ok' | 'error'; text: string }

/** The learner's profile: photo, name and learning goal. */
export default function ProfileCard({ bare, user, onSave, onAvatar, onSetting }: { bare?: boolean; user: User; onSave: (patch: { name: string; goal: string }) => Promise<void>; onAvatar: (file: File | null) => Promise<void>; onSetting: (patch: Partial<Pick<Settings, 'mascot' | 'mascot_on' | 'frame'>>) => void }) {
  const { t } = useI18n()
  const [looking, setLooking] = useState(false)
  const [name, setName] = useState(user.name)
  const [goal, setGoal] = useState(user.goal)
  const [busy, setBusy] = useState(false)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [note, setNote] = useState<Note | null>(null)
  const goals: { value: string; label: string }[] = GOALS.map((g) => ({ value: g.t, label: t(`goal.${g.key}.t` as Key) }))
  if (goal && !goals.some((g) => g.value === goal)) goals.unshift({ value: goal, label: goal }) // a goal saved some other way stays selectable
  const tidy = name.split(/\s+/).filter(Boolean).join(' ')
  const changed = tidy !== user.name || goal !== user.goal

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

  async function photo(file: File | null) {
    setPhotoBusy(true)
    setNote(null)
    try {
      await onAvatar(file)
    } catch (err) {
      setNote({ kind: 'error', text: t(IMAGE_ERRORS[imageProblem(err)]) })
    } finally {
      setPhotoBusy(false)
    }
  }

  return (
    <form className={bare ? undefined : 'card elev-sm'} data-profile onSubmit={save} noValidate style={{ padding: bare ? 0 : 18, gap: 16, display: 'flex', flexDirection: 'column' }}>
      {!bare && <div style={{ fontSize: 15, fontWeight: 500 }}>{t('prof.title')}</div>}
      <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
        <Avatar user={user} size={72} frame={user.settings.frame} />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {user.avatars_enabled ? (
            <>
              <PictureButton busy={photoBusy} ariaLabel={t(user.avatar ? 'prof.change' : 'prof.choose')} onFile={photo}><i className="ph ph-camera" />{t(user.avatar ? 'prof.change' : 'prof.choose')}</PictureButton>
              {user.avatar && <button type="button" className="btn btn-ghost" data-avatar-remove disabled={photoBusy} onClick={() => photo(null)}>{t('prof.remove')}</button>}
            </>
          ) : (
            <span data-no-photo style={{ fontSize: 12, color: 'var(--color-neutral-400)' }}>{t('prof.noPhoto')}</span>
          )}
          <button type="button" className="btn btn-secondary" data-look-open onClick={() => setLooking(true)}><i className="ph ph-palette" />{t('look.open')}</button>
        </div>
      </div>
      {looking && <Modal title={t('look.title')} onClose={() => setLooking(false)} width={620}><ProfileLook user={user} onSetting={onSetting} /></Modal>}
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
    </form>
  )
}

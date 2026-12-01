import { useEffect, useRef, useState } from 'react'
import { GOALS } from '../data'
import { OTHER_MAX, toggleGoal, type GoalPick } from './goals'
import { useI18n, type Key } from '../i18n'

type Props = { value: GoalPick; onChange: (v: GoalPick) => void; compact?: boolean }

/** Any number of the reasons for learning, and one in the learner's own words. Cards with a line of help in onboarding; in the profile
 *  (compact) one button that says what is picked, and the choices open under it. */
export default function GoalPicker({ value, onChange, compact = false }: Props) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (ev: MouseEvent) => box.current && !box.current.contains(ev.target as Node) && setOpen(false)
    const escape = (ev: KeyboardEvent) => ev.code === 'Escape' && setOpen(false)
    window.addEventListener('mousedown', away)
    window.addEventListener('keydown', escape)
    return () => (window.removeEventListener('mousedown', away), window.removeEventListener('keydown', escape))
  }, [open])

  if (compact) {
    const picked = [...GOALS.filter((g) => value.keys.includes(g.key)).map((g) => t(`goal.${g.key}.t` as Key)), ...(value.other.trim() ? [value.other.trim()] : [])]
    return (
      <div ref={box} data-goal-picker style={{ position: 'relative' }}>
        <button type="button" data-goal-open aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="input" style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', textAlign: 'left', cursor: 'pointer', color: picked.length ? 'inherit' : 'var(--color-neutral-400)' }}>
          <i className="ph ph-target" aria-hidden style={{ color: 'var(--color-accent)' }} />
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{picked.length ? picked.join(' · ') : t('goal.choose')}</span>
          <i className={`ph ${open ? 'ph-caret-up' : 'ph-caret-down'}`} aria-hidden />
        </button>
        {open && (
          <div className="card elev-md" role="group" data-goal-panel style={{ position: 'absolute', top: 'calc(100% + 6px)', left: 0, right: 0, zIndex: 6, padding: 8, gap: 2 }}>
            {GOALS.map((g) => {
              const on = value.keys.includes(g.key)
              return (
                <button key={g.key} type="button" data-goal={g.key} aria-pressed={on} onClick={() => onChange({ ...value, keys: toggleGoal(value.keys, g.key) })} className="btn btn-ghost" style={{ justifyContent: 'flex-start', gap: 10, width: '100%', color: on ? 'var(--color-accent)' : undefined }}>
                  <i className={`ph ${g.icon}`} />
                  <span style={{ flex: 1, textAlign: 'left' }}>{t(`goal.${g.key}.t` as Key)}</span>
                  {on && <i className="ph ph-check" aria-hidden />}
                </button>
              )
            })}
            <input className="input" data-goal-other aria-label={t('goal.otherLabel')} placeholder={t('goal.otherPh')} maxLength={OTHER_MAX} value={value.other} onChange={(ev) => onChange({ ...value, other: ev.target.value })} style={{ marginTop: 4 }} />
          </div>
        )}
      </div>
    )
  }

  return (
    <div data-goal-picker style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {GOALS.map((g) => {
        const on = value.keys.includes(g.key)
        const pick = () => onChange({ ...value, keys: toggleGoal(value.keys, g.key) })
        return (
          <button key={g.key} type="button" data-goal={g.key} aria-pressed={on} onClick={pick} className="card" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, border: 0, color: 'inherit', font: '500 14px var(--font-body)', cursor: 'pointer', textAlign: 'left', boxShadow: on ? 'inset 0 0 0 1.5px var(--color-accent)' : 'none' }}>
            <i className={`ph ${g.icon}`} style={{ fontSize: 20, color: 'var(--color-accent)' }} />
            <span style={{ flex: 1 }}>
              {t(`goal.${g.key}.t` as Key)}
              <span style={{ display: 'block', fontWeight: 400, fontSize: 12, color: 'var(--color-neutral-400)' }}>{t(`goal.${g.key}.d` as Key)}</span>
            </span>
            <i className={`ph ${on ? 'ph-check-square' : 'ph-square'}`} aria-hidden style={{ fontSize: 20, color: on ? 'var(--color-accent)' : 'var(--color-neutral-400)' }} />
          </button>
        )
      })}
      <input className="input" data-goal-other aria-label={t('goal.otherLabel')} placeholder={t('goal.otherPh')} maxLength={OTHER_MAX} value={value.other} onChange={(ev) => onChange({ ...value, other: ev.target.value })} />
    </div>
  )
}

import { GOALS } from '../data'
import { OTHER_MAX, toggleGoal, type GoalPick } from './goals'
import { useI18n, type Key } from '../i18n'

type Props = { value: GoalPick; onChange: (v: GoalPick) => void; compact?: boolean }

/** Any number of the reasons for learning, and one in the learner's own words. Cards with a line of help in onboarding, chips in the profile. */
export default function GoalPicker({ value, onChange, compact = false }: Props) {
  const { t } = useI18n()
  return (
    <div data-goal-picker style={{ display: 'flex', flexDirection: compact ? 'row' : 'column', flexWrap: compact ? 'wrap' : 'nowrap', gap: 8 }}>
      {GOALS.map((g) => {
        const on = value.keys.includes(g.key)
        const pick = () => onChange({ ...value, keys: toggleGoal(value.keys, g.key) })
        return compact ? (
          <button key={g.key} type="button" data-goal={g.key} aria-pressed={on} onClick={pick} className="btn btn-secondary" style={{ padding: '4px 12px', fontSize: 13, boxShadow: on ? 'inset 0 0 0 1.5px var(--color-accent)' : undefined, color: on ? 'var(--color-accent)' : undefined }}>
            <i className={`ph ${on ? 'ph-check' : g.icon}`} />{t(`goal.${g.key}.t` as Key)}
          </button>
        ) : (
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
      <input
        className="input"
        data-goal-other
        aria-label={t('goal.otherLabel')}
        placeholder={t('goal.otherPh')}
        maxLength={OTHER_MAX}
        value={value.other}
        onChange={(e) => onChange({ ...value, other: e.target.value })}
        style={compact ? { flexBasis: '100%' } : undefined}
      />
    </div>
  )
}

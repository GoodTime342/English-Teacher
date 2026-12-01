import { useState } from 'react'
import { useI18n } from '../i18n'
import Modal from '../ui/Modal'
import Segmented from '../ui/Segmented'
import { filterTeachers, firstPick, initialOf, type AgeFilter, type GenderFilter } from './teachers'
import type { AgeBand, Teacher } from '../types'

type Props = {
  teachers: Teacher[]
  /** The teacher chosen when the picker opens (the current one, or the one picked last time). */
  current: string | null | undefined
  /** 'start': before the chat opens; 'switch': during the chat. */
  purpose: 'start' | 'switch'
  /** The learner's age group; when unknown it is asked here (the teacher's pronouns depend on it). */
  ageBand: AgeBand | null | undefined
  onAgeBand: (band: AgeBand) => void
  onPick: (teacherId: string) => void
  onClose: () => void
}

/** Pick the teacher for this practice chat: a grid of teachers that can be narrowed by the teacher's gender and age. */
export default function TeacherPicker({ teachers, current, purpose, ageBand, onAgeBand, onPick, onClose }: Props) {
  const { t } = useI18n()
  const [gender, setGender] = useState<GenderFilter>('all')
  const [age, setAge] = useState<AgeFilter>('all')
  const [chosen, setChosen] = useState<string | null>(() => firstPick(teachers, current))
  const shown = filterTeachers(teachers, gender, age)
  const pick = teachers.find((x) => x.id === chosen)
  return (
    <Modal title={t(purpose === 'start' ? 'picker.title' : 'picker.switchTitle')} onClose={onClose} width={720}>
      <div data-teacher-picker style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {!ageBand && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 13, color: 'var(--color-neutral-400)' }}>{t('picker.you')}</div>
            <Segmented<AgeBand | ''> label={t('picker.you')} value="" onChange={(v) => v && onAgeBand(v)} wrap options={[{ value: 'under_18', label: t('picker.under18') }, { value: 'adult', label: t('picker.adult') }, { value: 'senior', label: t('picker.senior') }]} />
          </div>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <Segmented<GenderFilter> label={t('picker.gender')} value={gender} onChange={setGender} options={[{ value: 'all', label: t('picker.all') }, { value: 'female', label: t('picker.female') }, { value: 'male', label: t('picker.male') }]} />
          <Segmented<AgeFilter> label={t('picker.age')} value={age} onChange={setAge} options={[{ value: 'all', label: t('picker.all') }, { value: 'younger', label: t('picker.younger') }, { value: 'older', label: t('picker.older') }]} />
        </div>
        {shown.length === 0 && <div style={{ fontSize: 14, color: 'var(--color-neutral-400)' }}>{t('picker.none')}</div>}
        <div role="radiogroup" aria-label={t('picker.title')} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 10, maxHeight: '50vh', overflow: 'auto', padding: 2 }}>
          {shown.map((x) => (
            <button
              key={x.id}
              type="button"
              role="radio"
              aria-checked={x.id === chosen}
              data-teacher={x.id}
              className="card hovercard"
              onClick={() => setChosen(x.id)}
              onDoubleClick={() => onPick(x.id)}
              style={{ textAlign: 'left', gap: 6, cursor: 'pointer', boxShadow: x.id === chosen ? 'inset 0 0 0 2px var(--color-accent)' : undefined }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {x.avatar ? (
                  <img src={x.avatar} alt="" width={40} height={40} style={{ borderRadius: '50%', objectFit: 'cover' }} />
                ) : (
                  <span aria-hidden style={{ width: 40, height: 40, borderRadius: '50%', display: 'grid', placeItems: 'center', background: 'var(--color-accent-2-100)', color: 'var(--color-accent-800)', fontWeight: 600 }}>{initialOf(x)}</span>
                )}
                <span style={{ fontSize: 15, fontWeight: 500 }}>{x.name}</span>
              </div>
              {x.description && <span style={{ fontSize: 13, lineHeight: 1.45, color: 'var(--color-neutral-300)' }}>{x.description}</span>}
            </button>
          ))}
        </div>
        <button className="btn btn-primary" disabled={!pick} onClick={() => pick && onPick(pick.id)} style={{ alignSelf: 'flex-end' }}>
          {pick ? t(purpose === 'start' ? 'picker.start' : 'picker.switch', { name: pick.name }) : t('picker.title')}
        </button>
      </div>
    </Modal>
  )
}

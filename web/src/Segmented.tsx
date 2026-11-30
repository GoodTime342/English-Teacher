/** A pill-shaped single-choice control (used for language, pace and daily goal). */
export default function Segmented<T extends string | number>({ options, value, onChange, label, wrap }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string; wrap?: boolean }) {
  return (
    <div className={wrap ? 'seg seg-wrap' : 'seg'} role="group" aria-label={label}>
      {options.map((o, i) => (
        <button
          key={String(o.value)}
          type="button"
          aria-pressed={value === o.value}
          className="seg-opt"
          onClick={() => onChange(o.value)}
          style={{ border: 0, borderLeft: i ? '1px solid var(--color-divider)' : 0, background: 'transparent', color: value === o.value ? 'var(--color-accent)' : 'var(--color-text)', boxShadow: value === o.value ? 'inset 0 0 0 1px var(--color-accent)' : 'none' }}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

import type { ButtonHTMLAttributes } from 'react'

/** The colour of a chosen item (words picked in a list): a fresh teal, apart from the orange of the actions. */
export const PICK = '#1f9d8a'

/** A round tick box: an empty ring, filled with a check when chosen. */
export default function RoundCheck({ checked, onChange, label, size = 24, ...rest }: { checked: boolean; onChange: () => void; label: string; size?: number } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onChange' | 'children'>) {
  return (
    <button
      {...rest} type="button" role="checkbox" aria-checked={checked} aria-label={label}
      onClick={(e) => { e.stopPropagation(); onChange() }}
      style={{ width: size, height: size, borderRadius: '50%', padding: 0, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: '#fff', border: `2px solid ${checked ? PICK : 'var(--color-neutral-600, #b5aa98)'}`, background: checked ? PICK : 'transparent', transition: 'background .15s, border-color .15s' }}
    >
      {checked && <i className="ph-bold ph-check" aria-hidden style={{ fontSize: Math.round(size * 0.58) }} />}
    </button>
  )
}

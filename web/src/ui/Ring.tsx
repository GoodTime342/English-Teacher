import type { ReactNode } from 'react'

/** A round progress ring with something in the middle (a number, a score). The label is what a screen reader hears. */
export default function Ring({ value, max = 100, size = 72, stroke = 8, color = 'var(--color-accent)', track = 'var(--color-sunk)', label, children }: { value: number; max?: number; size?: number; stroke?: number; color?: string; track?: string; label: string; children?: ReactNode }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const frac = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0
  return (
    <span role="img" aria-label={label} style={{ position: 'relative', width: size, height: size, flex: 'none', display: 'inline-grid', placeItems: 'center' }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden style={{ position: 'absolute', inset: 0, transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
        {frac > 0 && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${c * frac} ${c}`} style={{ transition: 'stroke-dasharray .5s' }} />}
      </svg>
      <span style={{ position: 'relative', textAlign: 'center', lineHeight: 1.1 }}>{children}</span>
    </span>
  )
}

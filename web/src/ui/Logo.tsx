import { useId, type CSSProperties } from 'react'

/** The Parlavo mark: a P whose bowl is a speech bubble and whose stem is the bubble's tail, the first letter of the name
 *  already talking (concept A of the "Parlavo logo" design canvas). The counter of the P is cut out with a mask, so the
 *  page shows through on any background. The mark takes `color` (the accent by default); `animate` makes the counter
 *  pulse, for when somebody is speaking. */
export default function Logo({ size = 28, color, animate = false, style }: { size?: number; color?: string; animate?: boolean; style?: CSSProperties }) {
  const mask = `logo-cut-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  return (
    <svg className="logo-mark" data-logo data-animate={animate || undefined} viewBox="0 0 100 100" width={size} height={size} aria-hidden style={{ flex: 'none', ...style, ...(color ? { ['--logo-bubble' as string]: color } : {}) }}>
      <defs>
        <mask id={mask}>
          <rect width="100" height="100" fill="white" />
          <circle className="logo-counter" cx="54" cy="40" r="13" fill="black" />
        </mask>
      </defs>
      <g className="logo-bubble" mask={`url(#${mask})`}>
        <rect x="16" y="10" width="70" height="60" rx="30" fill="currentColor" />
        <path d="M16 40 V86 Q16 95 25 91 L42 79 V40 Z" fill="currentColor" />
      </g>
    </svg>
  )
}

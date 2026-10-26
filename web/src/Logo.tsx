import type { CSSProperties } from 'react'

/** The Talkwise mark: a speech bubble (one-on-one conversation) carrying five bars (the sound of speaking), its tail pointing
 *  down-left toward the learner. Drawn from the design in `Talkwise Logo.dc.html`. The bubble takes `color` (the accent by
 *  default), the bars `barColor`; `animate` makes the bars move, for when somebody is speaking. */
export default function Logo({ size = 28, color, barColor, animate = false, style }: { size?: number; color?: string; barColor?: string; animate?: boolean; style?: CSSProperties }) {
  return (
    <svg className="logo-mark" data-logo data-animate={animate || undefined} viewBox="0 0 100 100" width={size} height={size} aria-hidden style={{ flex: 'none', ...style, ...(color ? { ['--logo-bubble' as string]: color } : {}), ...(barColor ? { ['--logo-bars' as string]: barColor } : {}) }}>
      <g className="logo-bubble">
        <rect x="6" y="6" width="88" height="68" rx="30" fill="currentColor" />
        <polygon points="24,68 18,94 48,72" fill="currentColor" stroke="currentColor" strokeWidth="6" strokeLinejoin="round" />
      </g>
      <g className="logo-bars">
        {[[23, 33, 14], [36, 24, 32], [49, 17, 46], [62, 26, 28], [75, 34, 12]].map(([x, y, h], i) => (
          <rect key={x} x={x} y={y} width="8" height={h} rx="4" fill="currentColor" style={{ animationDelay: `${i * 0.12}s` }} />
        ))}
      </g>
    </svg>
  )
}

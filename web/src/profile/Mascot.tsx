import { spikes, type MascotId } from './mascots'

const INK = '#2b2220'
const CREAM = '#fff7ea'
const BEAK = '#f2b84b'

const Eye = ({ x, y, r }: { x: number; y: number; r: number }) => (
  <g className="m-eye">
    <circle cx={x} cy={y} r={r} fill={INK} />
    <circle cx={x + 2} cy={y - 2} r={r / 3} fill="#fff" />
  </g>
)

// moving parts: a group around each, so the animation does not replace the part's own transform
const Wing = ({ side, children }: { side: 'l' | 'r'; children: React.ReactNode }) => <g className={`m-wing ${side}`}>{children}</g>
const Foot = ({ side, children }: { side: 'l' | 'r'; children: React.ReactNode }) => <g className={`m-foot ${side}`}>{children}</g>

const ART: Record<MascotId, React.ReactNode> = {
  pip: (
    <>
      <ellipse cx="100" cy="188" rx="46" ry="6" fill="#000" opacity=".08" />
      <ellipse cx="100" cy="118" rx="56" ry="64" fill="var(--color-accent-2)" />
      <Wing side="l"><ellipse cx="44" cy="125" rx="15" ry="34" transform="rotate(14 44 125)" fill="var(--color-accent)" /></Wing>
      <Wing side="r"><ellipse cx="156" cy="125" rx="15" ry="34" transform="rotate(-14 156 125)" fill="var(--color-accent)" /></Wing>
      <ellipse cx="100" cy="142" rx="34" ry="38" fill="var(--color-accent-2-200)" />
      <ellipse cx="86" cy="42" rx="7" ry="16" transform="rotate(-22 86 42)" fill="var(--color-accent)" />
      <ellipse cx="100" cy="36" rx="7" ry="18" fill="var(--color-accent-600)" />
      <ellipse cx="114" cy="42" rx="7" ry="16" transform="rotate(22 114 42)" fill="var(--color-accent)" />
      <ellipse cx="100" cy="90" rx="42" ry="34" fill={CREAM} />
      <Eye x={82} y={88} r={7} />
      <Eye x={118} y={88} r={7} />
      <circle cx="68" cy="102" r="7" fill="var(--color-accent-300)" opacity=".6" />
      <circle cx="132" cy="102" r="7" fill="var(--color-accent-300)" opacity=".6" />
      <path d="M90 98 Q100 92 110 98 L100 118 Z" fill={BEAK} />
      <Foot side="l"><ellipse cx="84" cy="186" rx="11" ry="5" fill={BEAK} /></Foot>
      <Foot side="r"><ellipse cx="116" cy="186" rx="11" ry="5" fill={BEAK} /></Foot>
    </>
  ),
  olu: (
    <>
      <ellipse cx="100" cy="190" rx="46" ry="6" fill="#000" opacity=".08" />
      <polygon points="52,60 48,22 86,44" fill="#8a5a3c" stroke="#8a5a3c" strokeWidth="8" strokeLinejoin="round" />
      <polygon points="148,60 152,22 114,44" fill="#8a5a3c" stroke="#8a5a3c" strokeWidth="8" strokeLinejoin="round" />
      <ellipse cx="100" cy="116" rx="60" ry="66" fill="#8a5a3c" />
      <Wing side="l"><ellipse cx="42" cy="132" rx="12" ry="32" transform="rotate(10 42 132)" fill="#74482f" /></Wing>
      <Wing side="r"><ellipse cx="158" cy="132" rx="12" ry="32" transform="rotate(-10 158 132)" fill="#74482f" /></Wing>
      <ellipse cx="100" cy="144" rx="38" ry="38" fill="#f3dcc0" />
      <path d="M84 130 q4 6 8 0 M108 130 q4 6 8 0 M96 148 q4 6 8 0 M80 158 q4 6 8 0 M112 158 q4 6 8 0" stroke="#8a5a3c" strokeWidth="3" fill="none" strokeLinecap="round" opacity=".45" />
      <circle cx="74" cy="88" r="26" fill={CREAM} />
      <circle cx="126" cy="88" r="26" fill={CREAM} />
      <Eye x={74} y={90} r={8} />
      <Eye x={126} y={90} r={8} />
      <circle cx="74" cy="88" r="26" fill="none" stroke={INK} strokeWidth="4" />
      <circle cx="126" cy="88" r="26" fill="none" stroke={INK} strokeWidth="4" />
      <polygon points="94,102 106,102 100,116" fill={BEAK} stroke={BEAK} strokeWidth="3" strokeLinejoin="round" />
      <Foot side="l"><ellipse cx="86" cy="188" rx="11" ry="5" fill={BEAK} /></Foot>
      <Foot side="r"><ellipse cx="114" cy="188" rx="11" ry="5" fill={BEAK} /></Foot>
    </>
  ),
  fenn: (
    <>
      <g className="m-tail">
        <ellipse cx="160" cy="152" rx="15" ry="38" transform="rotate(32 160 152)" fill="var(--color-accent)" />
        <circle cx="178" cy="122" r="11" fill={CREAM} />
      </g>
      <ellipse cx="100" cy="186" rx="48" ry="34" fill="var(--color-accent)" />
      <rect x="62" y="146" width="76" height="17" rx="8.5" fill="var(--color-accent-2)" />
      <rect x="116" y="156" width="15" height="30" rx="7" fill="var(--color-accent-2)" />
      <polygon points="46,78 52,22 92,50" fill="var(--color-accent)" stroke="var(--color-accent)" strokeWidth="8" strokeLinejoin="round" />
      <polygon points="154,78 148,22 108,50" fill="var(--color-accent)" stroke="var(--color-accent)" strokeWidth="8" strokeLinejoin="round" />
      <polygon points="58,64 59,38 80,52" fill={CREAM} stroke={CREAM} strokeWidth="4" strokeLinejoin="round" />
      <polygon points="142,64 141,38 120,52" fill={CREAM} stroke={CREAM} strokeWidth="4" strokeLinejoin="round" />
      <ellipse cx="100" cy="100" rx="64" ry="52" fill="var(--color-accent)" />
      <ellipse cx="72" cy="116" rx="32" ry="24" fill={CREAM} />
      <ellipse cx="128" cy="116" rx="32" ry="24" fill={CREAM} />
      <Eye x={78} y={92} r={7} />
      <Eye x={122} y={92} r={7} />
      <ellipse cx="100" cy="108" rx="8" ry="6" fill={INK} />
      <path d="M100 114 v5 M100 119 q-7 8 -14 2 M100 119 q7 8 14 2" stroke={INK} strokeWidth="3" fill="none" strokeLinecap="round" />
    </>
  ),
  tilly: (
    <>
      <ellipse cx="100" cy="190" rx="60" ry="6" fill="#000" opacity=".08" />
      <Foot side="l"><ellipse cx="50" cy="172" rx="19" ry="13" fill="var(--color-accent-2-300)" /></Foot>
      <Foot side="r"><ellipse cx="150" cy="172" rx="19" ry="13" fill="var(--color-accent-2-300)" /></Foot>
      <ellipse cx="100" cy="168" rx="70" ry="14" fill="#e8d9a8" />
      <ellipse cx="100" cy="128" rx="74" ry="54" fill="var(--color-accent-2)" />
      <polygon points="100,98 122,110 122,134 100,146 78,134 78,110" fill="none" stroke="var(--color-accent-2-200)" strokeWidth="4" strokeLinejoin="round" />
      <path d="M100 98 V80 M122 110 L140 100 M122 134 L142 142 M100 146 V160 M78 134 L58 142 M78 110 L60 100" stroke="var(--color-accent-2-200)" strokeWidth="4" fill="none" strokeLinecap="round" />
      <g className="m-head">
        <ellipse cx="100" cy="68" rx="34" ry="30" fill="var(--color-accent-2-300)" />
        <Eye x={87} y={64} r={6.5} />
        <Eye x={113} y={64} r={6.5} />
        <circle cx="76" cy="76" r="6" fill="var(--color-accent-300)" opacity=".6" />
        <circle cx="124" cy="76" r="6" fill="var(--color-accent-300)" opacity=".6" />
        <path d="M91 76 q9 8 18 0" stroke={INK} strokeWidth="3" fill="none" strokeLinecap="round" />
      </g>
    </>
  ),
  hedgy: (
    <>
      <ellipse cx="100" cy="190" rx="52" ry="6" fill="#000" opacity=".08" />
      <polygon points={spikes()} fill="#6b4531" stroke="#6b4531" strokeWidth="4" strokeLinejoin="round" />
      <ellipse cx="100" cy="126" rx="58" ry="54" fill="#b98a62" />
      <circle cx="62" cy="84" r="12" fill="#b98a62" />
      <circle cx="138" cy="84" r="12" fill="#b98a62" />
      <circle cx="62" cy="85" r="6" fill="#f3dcc0" />
      <circle cx="138" cy="85" r="6" fill="#f3dcc0" />
      <ellipse cx="100" cy="130" rx="42" ry="38" fill="#f3dcc0" />
      <Eye x={84} y={120} r={6} />
      <Eye x={116} y={120} r={6} />
      <circle cx="70" cy="136" r="9" fill="var(--color-accent-300)" opacity=".65" />
      <circle cx="130" cy="136" r="9" fill="var(--color-accent-300)" opacity=".65" />
      <ellipse cx="100" cy="132" rx="6" ry="5" fill={INK} />
      <path d="M94 142 q6 5 12 0" stroke={INK} strokeWidth="3" fill="none" strokeLinecap="round" />
      <Foot side="l"><circle cx="80" cy="164" r="11" fill="#b98a62" /><ellipse cx="82" cy="186" rx="12" ry="5" fill="#b98a62" /></Foot>
      <Foot side="r"><circle cx="120" cy="164" r="11" fill="#b98a62" /><ellipse cx="118" cy="186" rx="12" ry="5" fill="#b98a62" /></Foot>
    </>
  ),
}

/** One of the study buddies, drawn as an SVG that scales to `size`. They blink; with `moving` their feet step, wings flap, tail wags (App.css). */
export default function Mascot({ id, size = 96, label, moving = false }: { id: MascotId; size?: number; label?: string; moving?: boolean }) {
  return (
    <svg data-mascot-art={id} data-moving={moving} viewBox="0 0 200 200" width={size} height={size} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} style={{ display: 'block' }}>
      {ART[id]}
    </svg>
  )
}

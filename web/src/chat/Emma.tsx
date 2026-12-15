import { useId } from 'react'
import type { EmmaMode } from './emmaMode'

// Emma, the Talkwise speech bubble come to life (the "Emma Mascot" design). Her look changes with what is going on in the chat.
const LOOK: Record<EmmaMode, { mouth: string; fill: string; body: string; lean: number }> = {
  idle: { mouth: 'M84 116 Q100 132 116 116', fill: 'none', body: 'emma-float 3.2s ease-in-out infinite', lean: 0 },
  listening: { mouth: 'M92 120 Q100 112 108 120 Q100 130 92 120 Z', fill: 'var(--color-text)', body: 'emma-float 2.4s ease-in-out infinite', lean: 7 },
  thinking: { mouth: 'M90 122 Q100 119 112 116', fill: 'none', body: 'emma-float 4s ease-in-out infinite', lean: -3 },
  talking: { mouth: 'M86 114 Q100 138 114 114 Z', fill: 'var(--color-text)', body: 'emma-float 1.6s ease-in-out infinite', lean: 3 },
  happy: { mouth: 'M82 112 Q100 142 118 112 Z', fill: 'var(--color-text)', body: 'emma-jump .65s ease-in-out 2', lean: 0 },
  correcting: { mouth: 'M86 122 Q93 115 100 122 Q107 129 114 122', fill: 'none', body: 'emma-shake .5s ease-in-out 2', lean: -7 },
}

/** Where her pupils look (px in her own drawing): towards the pointer, or a fixed glance in some modes. */
function pupil(mode: EmmaMode, look: { x: number; y: number }, hero: boolean) {
  if (mode === 'listening') return { x: hero ? -5 : 5, y: 2 }
  if (mode === 'thinking') return { x: -4, y: -6 }
  if (mode === 'correcting') return { x: 0, y: 3 }
  return look
}

/** Emma, whole: bubble body, sprout, arms, eyes that follow `look`, and a mouth, brows, thought dots, sound waves or sparks for her mode. */
export default function Emma({ mode, size = 160, hover = false, look = { x: 0, y: 0 }, hero = false }: { mode: EmmaMode; size?: number; hover?: boolean; look?: { x: number; y: number }; hero?: boolean }) {
  const id = useId()
  const p = LOOK[mode]
  const eye = pupil(mode, look, hero)
  const eyeRy = mode === 'happy' ? 9 : mode === 'listening' ? 19 : 16
  const happyEyes = hero && mode === 'happy'
  const lean = hero && mode === 'listening' ? -p.lean : p.lean
  const bodyFill = hero ? `url(#${id}-fill)` : 'var(--color-accent)'
  const sparks = (delay: number) => (mode === 'happy' ? `emma-spark .9s ease-out ${delay}s 2` : 'none')
  return (
    <svg data-emma={mode} data-emma-hero={hero || undefined} viewBox="0 0 200 210" width={size} height={(size * 210) / 200} aria-hidden style={{ display: 'block', overflow: 'visible' }}>
      {hero && (
        <defs>
          <linearGradient id={`${id}-fill`} gradientUnits="userSpaceOnUse" x1="55" y1="42" x2="129" y2="159">
            <stop stopColor="#955de1" /><stop offset="1" stopColor="var(--color-accent)" />
          </linearGradient>
          <filter id={`${id}-rim`} x="-20%" y="-20%" width="140%" height="140%" colorInterpolationFilters="sRGB">
            <feMorphology in="SourceAlpha" operator="dilate" radius="2.6" result="rim" />
            <feFlood floodColor="#f3e7ff" />
            <feComposite in2="rim" operator="in" />
            <feMerge><feMergeNode /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>
      )}
      <ellipse cx="100" cy="196" rx={mode === 'happy' ? 40 : 52} ry="7" fill="var(--color-accent-2-800)" opacity=".18" style={{ transition: 'rx .3s' }} />
      <g filter={hero ? `url(#${id}-rim)` : undefined} style={{ animation: p.body, transformOrigin: '100px 190px' }}>
        <g style={{ transform: `rotate(${lean}deg)`, transformOrigin: '100px 180px', transition: 'transform .45s cubic-bezier(.3,1.4,.5,1)' }}>
          <g style={{ transformOrigin: '100px 44px', animation: 'emma-sway 2.6s ease-in-out infinite' }}>
            <circle cx="104" cy="22" r="18" fill="var(--color-accent-2-300)" opacity={mode === 'listening' && !hero ? 0.9 : 0} style={{ transition: 'opacity .3s' }} />
            <path d="M100 44 Q99 32 104 22" stroke="var(--color-accent-2-700)" strokeWidth="4" fill="none" strokeLinecap="round" />
            <ellipse cx="94" cy="24" rx="10" ry="5.5" transform="rotate(-30 94 24)" fill="var(--color-accent-2)" />
            <ellipse cx="113" cy="18" rx="11" ry="6" transform="rotate(25 113 18)" fill="var(--color-accent-2-600)" />
          </g>
          <ellipse cx="34" cy="128" rx="13" ry="17" transform="rotate(20 34 128)" fill="var(--color-accent-600)" />
          <g style={{ transformOrigin: hero ? '155px 107px' : '160px 132px', animation: hover ? 'emma-wave .7s ease-in-out infinite' : 'none' }}>
            <ellipse cx="166" cy="126" rx="13" ry="17" transform="rotate(-20 166 126)" fill="var(--color-accent-600)" />
          </g>
          <polygon points="60,146 46,182 96,154" fill={bodyFill} stroke={bodyFill} strokeWidth="8" strokeLinejoin="round" />
          <rect x="30" y="42" width="140" height="116" rx="54" fill={bodyFill} />
          <ellipse cx="86" cy={hero ? 59 : 64} rx="28" ry={hero ? 7 : 10} fill="#fff" opacity=".14" />
          <g opacity={mode === 'correcting' ? 1 : 0} style={{ transition: 'opacity .25s' }}>
            <path d="M64 70 Q74 66 84 64" stroke="var(--color-text)" strokeWidth="4" fill="none" strokeLinecap="round" />
            <path d="M116 64 Q126 66 136 70" stroke="var(--color-text)" strokeWidth="4" fill="none" strokeLinecap="round" />
          </g>
          {hero && mode === 'thinking' && <path d="M64 72 Q73 62 84 67 M116 72 Q125 66 135 72" stroke="var(--color-text)" strokeWidth="4" fill="none" strokeLinecap="round" />}
          {happyEyes ? (
            <path d="M62 96 Q76 75 90 96 M110 96 Q124 75 138 96" stroke="var(--color-text)" strokeWidth="6" fill="none" strokeLinecap="round" />
          ) : (
            <g style={{ transformOrigin: '100px 94px', animation: 'emma-blink 4.6s infinite' }}>
              <ellipse cx="76" cy="94" rx="15" ry={eyeRy} fill="#fffaf2" style={{ transition: 'ry .2s' }} />
              <ellipse cx="124" cy="94" rx="15" ry={eyeRy} fill="#fffaf2" style={{ transition: 'ry .2s' }} />
              <g style={{ transform: `translate(${eye.x}px, ${eye.y}px)`, transition: 'transform .18s ease-out' }}>
                <circle cx="76" cy="95" r="8" fill="var(--color-text)" />
                <circle cx="79" cy="92" r="2.6" fill="#fff" />
                <circle cx="124" cy="95" r="8" fill="var(--color-text)" />
                <circle cx="127" cy="92" r="2.6" fill="#fff" />
              </g>
            </g>
          )}
          <circle cx="56" cy="118" r="9" fill="var(--color-accent-300)" opacity={mode === 'happy' || hover ? 0.9 : 0.45} style={{ transition: 'opacity .3s' }} />
          <circle cx="144" cy="118" r="9" fill="var(--color-accent-300)" opacity={mode === 'happy' || hover ? 0.9 : 0.45} style={{ transition: 'opacity .3s' }} />
          <g style={{ transformOrigin: '100px 120px', animation: mode === 'talking' ? 'emma-talk .22s ease-in-out infinite' : 'none' }}>
            <path d={p.mouth} fill={p.fill} stroke="var(--color-text)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
            {happyEyes && <path d="M91 124 Q100 117 109 124 Q100 130 91 124Z" fill="var(--color-accent-300)" />}
          </g>
          <g opacity={mode === 'thinking' ? 1 : 0} style={{ transition: 'opacity .2s' }}>
            <circle cx="160" cy="34" r="5" fill="var(--color-accent-2-700)" style={{ animation: 'emma-think 1s infinite' }} />
            <circle cx="174" cy="20" r="6.5" fill="var(--color-accent-2-700)" style={{ animation: 'emma-think 1s .2s infinite' }} />
            <circle cx="190" cy="4" r="8" fill="var(--color-accent-2-700)" style={{ animation: 'emma-think 1s .4s infinite' }} />
          </g>
          <g opacity={mode === 'listening' ? 1 : 0} style={{ transition: 'opacity .2s' }}>
            <path d="M182 100 Q190 112 182 124" stroke="var(--color-accent-2-700)" strokeWidth="4" fill="none" strokeLinecap="round" style={{ transformOrigin: '176px 112px', animation: 'emma-ear 1.2s infinite' }} />
            <path d="M190 92 Q202 112 190 132" stroke="var(--color-accent-2-700)" strokeWidth="4" fill="none" strokeLinecap="round" style={{ transformOrigin: '176px 112px', animation: 'emma-ear 1.2s .3s infinite' }} />
          </g>
        </g>
      </g>
      <g opacity={mode === 'happy' ? 1 : 0}>
        <path d="M28 40 l4 10 10 4 -10 4 -4 10 -4 -10 -10 -4 10 -4z" fill="var(--color-accent-2-600)" style={{ transformOrigin: '28px 54px', animation: sparks(0) }} />
        <path d="M176 52 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3z" fill="var(--color-accent)" style={{ transformOrigin: '176px 63px', animation: sparks(0.15) }} />
        <path d="M150 8 l2.5 6 6 2.5 -6 2.5 -2.5 6 -2.5 -6 -6 -2.5 6 -2.5z" fill="var(--color-accent-2-700)" style={{ transformOrigin: '150px 16px', animation: sparks(0.3) }} />
      </g>
    </svg>
  )
}

/** Emma's small round face for headers: two eye bars on the accent circle, leaning and widening with her mode. */
export function EmmaFace({ mode, size = 40 }: { mode: EmmaMode; size?: number }) {
  const h = (mode === 'happy' ? 5 : mode === 'listening' ? 14 : 11) * (size / 40)
  return (
    <span data-emma-face={mode} aria-hidden style={{ width: size, height: size, flex: 'none', borderRadius: '50%', background: 'var(--color-accent)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: size * 0.175, transform: `rotate(${LOOK[mode].lean}deg)`, transition: 'transform .4s' }}>
      {[0, 1].map((i) => <span key={i} style={{ width: size * 0.175, height: h, borderRadius: size * 0.1, background: '#fffaf2', transition: 'height .2s' }} />)}
    </span>
  )
}

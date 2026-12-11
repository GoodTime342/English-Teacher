import { useEffect, useRef, useState, type CSSProperties } from 'react'
import Brand from '../ui/Brand'
import Logo from '../ui/Logo'
import { VERSION } from '../version'
import { useI18n, type Key } from '../i18n'
import Login from '../auth/Login'
import Mascot from '../profile/Mascot'
import { MASCOTS, type MascotId } from '../profile/mascots'
import Modal from '../ui/Modal'
import { authDialogOf } from '../shell/route'
import type { MockSession } from '../auth/session'
import { useTheme } from '../ui/themeContext'
import cafePhoto from '../assets/conversation-cafe.webp'
import './landing.css'

type Line = { who: 'ai' | 'me'; text: string; fix?: string; talk?: number }

/** What the demo conversation says (practice lines stay English, as in the app's scenarios). */
const SCRIPT: Line[] = [
  { who: 'ai', text: 'Hi! Welcome to Blue Door Café. What can I get you?', talk: 1800 },
  { who: 'me', text: 'I want a latte, please.' },
  { who: 'ai', text: 'Coming right up! Polite tip:', fix: "I'd like a latte", talk: 1800 },
  { who: 'me', text: "I'd like it to go, please." },
  { who: 'ai', text: 'Perfect! That sounded very natural.', talk: 1600 },
]
/** The pronunciation section's sound chart: a made-up attempt at "latte", one tile a sound. */
const SOUNDS: { s: string; n: number; band: 'ok' | 'warn' | 'bad' }[] = [{ s: 'l', n: 90, band: 'ok' }, { s: 'æ', n: 38, band: 'bad' }, { s: 't', n: 70, band: 'warn' }, { s: 'eɪ', n: 84, band: 'ok' }]
const SCENARIOS: [string, string][] = [['A1', 'Introducing yourself'], ['A2', 'Asking for directions'], ['B1', 'Ordering at a café'], ['B1', 'Booking a hotel'], ['B2', 'Job interview'], ['C1', 'Debating remote work'], ['A2', 'Shopping for clothes'], ['B2', 'Small talk at work'], ['C2', 'Negotiating a contract'], ['B1', 'Seeing a doctor']]
const LEVELS = [
  { level: 'A1', tone: 'mint', icon: 'hand-waving' },
  { level: 'A2', tone: 'mint', icon: 'map-pin' },
  { level: 'B1', tone: 'peach', icon: 'coffee' },
  { level: 'B2', tone: 'peach', icon: 'briefcase' },
  { level: 'C1', tone: 'violet', icon: 'chats-circle' },
  { level: 'C2', tone: 'ink', icon: 'handshake' },
] as const
const WAVE = [0.9, 0.6, 1.1, 0.7, 1, 0.5, 0.8]
const BUDDY_TAG: Record<MascotId, string> = { pip: 'tag-accent-2', olu: 'tag-accent', fenn: 'tag-accent', tilly: 'tag-accent-2', hedgy: 'tag-neutral' }
const PATROL: Record<MascotId, { secs: number; delay: number }> = { pip: { secs: 11, delay: -3 }, olu: { secs: 16, delay: -9 }, fenn: { secs: 8, delay: -1 }, tilly: { secs: 24, delay: -12 }, hedgy: { secs: 14, delay: -6 } }

const section: CSSProperties = { maxWidth: 1200, margin: '0 auto', padding: '80px 32px' }
const h2: CSSProperties = { margin: 0 }

/** The landing page for people who are not signed in: what Parlavo is, and a small "Log in" in the corner that opens the sign-in card in a
 *  pop-up (every button that starts the app opens it too). `notice` (the session ended) opens it straight away. */
export default function Landing({ onLogin, notice, signedIn = false, onOpen }: { onLogin?: (s: MockSession) => void; notice?: Key | null; signedIn?: boolean; onOpen?: () => void }) {
  const { t, lang, setLang } = useI18n()
  const { theme, setPref } = useTheme()
  const [dialog, setDialog] = useState<null | 'login' | 'signup'>(signedIn ? null : (authDialogOf(window.location.pathname) ?? (notice ? 'login' : null)))
  const pushed = useRef(false) // the pop-up added an entry to the browser's history (so closing it can go back)
  const [step, setStep] = useState(3)

  const [look, setLook] = useState({ x: 0, y: 0 })
  const emma = useRef<HTMLDivElement>(null)
  const raf = useRef(0)

  // the demo conversation: the other side types, then speaks; the learner's line appears; then it starts over
  useEffect(() => {
    const m = SCRIPT[Math.floor(step / 2)]
    const wait = step >= SCRIPT.length * 2 ? 2600 : step % 2 === 0 ? (m.who === 'ai' ? 1000 : 700) : (m.talk ?? 1500)
    const id = window.setTimeout(() => setStep(step >= SCRIPT.length * 2 ? 0 : step + 1), wait)
    return () => window.clearTimeout(id)
  }, [step])

  // sections fade in as they scroll into view (the ones already on screen stay as they are)
  useEffect(() => {
    if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const io = new IntersectionObserver((entries) => entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible')
        io.unobserve(entry.target)
      }
    }), { threshold: 0.08 })
    document.querySelectorAll('[data-reveal]').forEach((el) => {
      if (el.getBoundingClientRect().top <= window.innerHeight) return
      el.classList.add('is-revealing')
      io.observe(el)
    })
    return () => io.disconnect()
  }, [])

  const onMove = (e: React.MouseEvent) => {
    const el = emma.current
    if (!el || raf.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const { clientX: cx, clientY: cy } = e
    raf.current = requestAnimationFrame(() => {
      raf.current = 0
      const r = el.getBoundingClientRect()
      const dx = cx - (r.left + r.width / 2), dy = cy - (r.top + r.height * 0.45)
      const d = Math.max(Math.hypot(dx, dy), 1), k = Math.min(d / 200, 1) * 5
      setLook({ x: +((dx / d) * k).toFixed(1), y: +((dy / d) * k).toFixed(1) })
    })
  }

  const shown = Math.floor(step / 2) + (step % 2 === 1 ? 1 : 0)
  const next = SCRIPT[step % 2 === 0 ? Math.floor(step / 2) : -1]
  const typing = !!next && next.who === 'ai'
  const listening = !!next && next.who === 'me'
  const last = SCRIPT[shown - 1]
  const talking = step % 2 === 1 && !!last && last.who === 'ai'
  const demo = SCRIPT.slice(0, shown).slice(-3)
  const lean = listening ? 6 : talking ? 2 : 0
  const px = listening ? 5 : look.x, py = listening ? 2 : look.y
  const mouthD = talking ? 'M86 114 Q100 138 114 114 Z' : listening ? 'M92 120 Q100 112 108 120 Q100 130 92 120 Z' : 'M84 116 Q100 132 116 116'
  const dark = theme === 'dark'
  // the pop-up has an address (/login, /signup) when the visitor is on the landing page itself; the back button closes it
  const open = (m: 'login' | 'signup') => () => {
    if (signedIn) return onOpen?.() // a learner who is signed in goes into the app
    setDialog(m)
    if (window.location.pathname === '/') {
      window.history.pushState(null, '', `/${m}`)
      pushed.current = true
    }
  }
  const close = () => {
    setDialog(null)
    if (!authDialogOf(window.location.pathname)) return
    if (pushed.current) window.history.back()
    else window.history.replaceState(null, '', '/')
    pushed.current = false
  }
  useEffect(() => {
    const onPop = () => setDialog(authDialogOf(window.location.pathname))
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const steps = [
    { icon: 'map-trifold', title: t('lp.step1'), text: t('lp.step1d') },
    { icon: 'microphone-stage', title: t('lp.step2'), text: t('lp.step2d') },
    { icon: 'chart-line-up', title: t('lp.step3'), text: t('lp.step3d') },
  ]
  const fixes = [
    { pre: '', wrong: 'I want', post: ' a coffee, please.', right: "I'd like a coffee, please.", why: t('lp.why1'), delay: '0s' },
    { pre: 'Yes, ', wrong: 'I am agree', post: ' with you.', right: 'Yes, I agree with you.', why: t('lp.why2'), delay: '1.3s' },
    { pre: 'This one is ', wrong: 'more cheaper', post: '.', right: 'This one is cheaper.', why: t('lp.why3'), delay: '2.6s' },
  ]

  return (
    <div className="lp" data-landing onMouseMove={onMove}>
      <header className="lp-header">
        <div className="lp-header-in">
          <Brand style={{ padding: 0 }} />
          <nav className="lp-nav" aria-label="Parlavo">
            <a href="#how">{t('lp.navHow')}</a>
            <a href="#corrections">{t('lp.navCorrections')}</a>
            <a href="#pron">{t('land2.navPron')}</a>
            <a href="#levels">{t('lp.navLevels')}</a>
            <a href="#price">{t('land2.navPrice')}</a>
          </nav>
          <div className="lp-corner" data-landing-corner>
            <button type="button" className="topbar-btn" data-landing-lang={lang} aria-label={t('top.lang')} title={t('top.lang')} onClick={() => setLang(lang === 'en' ? 'vi' : 'en')}><i className="ph ph-translate" /><span className="topbar-code">{lang.toUpperCase()}</span></button>
            <button type="button" className="topbar-btn" data-landing-theme aria-label={t(dark ? 'top.toLight' : 'top.toDark')} title={t(dark ? 'top.toLight' : 'top.toDark')} onClick={() => setPref(dark ? 'light' : 'dark')}><i className={`ph ${dark ? 'ph-sun' : 'ph-moon'}`} /></button>
            {signedIn ? (
              <button type="button" className="btn btn-primary" data-landing-open onClick={onOpen}>{t('lp.open')}<i className="ph ph-arrow-right" /></button>
            ) : (
              <>
                <button type="button" className="btn btn-secondary" data-landing-login onClick={open('login')}><i className="ph ph-sign-in" />{t('lp.login')}</button>
                <button type="button" className="btn btn-primary lp-start" data-landing-start onClick={open('signup')}>{t('lp.start')}</button>
              </>
            )}
          </div>
        </div>
      </header>

      <section className="lp-hero">
        <div className="lp-hero-copy">
          <span className="lp-hero-tag"><i className="ph ph-waveform" aria-hidden />{t('lp.heroTag')}</span>
          <h1 className="lp-hero-h1"><span>{t('lp.heroTitle')}</span>{' '}<em>{t('lp.heroTitleEmphasis')}</em></h1>
          <p className="lp-hero-text">{t('lp.heroText')}</p>
          <div className="lp-hero-actions">
            <button type="button" className="btn btn-primary btn-lg" data-landing-test onClick={open('signup')}>{t(signedIn ? 'lp.open' : 'lp.start')}<i className="ph ph-arrow-right" aria-hidden /></button>
            <a href="#how" className="btn btn-lg lp-btn-surface">{t('lp.see')}</a>
          </div>
          <div className="lp-hero-available">
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 22 }} aria-hidden>
              {WAVE.map((d, i) => <span key={i} style={{ width: 3, height: 18, borderRadius: 2, background: 'var(--color-accent)', transformOrigin: 'bottom', animation: `lp-wavebar ${d}s ease-in-out infinite` }} />)}
            </div>
            {t('lp.always')}
          </div>
          <span className="lp-muted" data-landing-free>{t('land2.free')} · {t('lp.levelCheck')}</span>
        </div>

        <div className="lp-art" aria-hidden>
          <img className="lp-hero-photo" src={cafePhoto} width="1280" height="854" alt="" fetchPriority="high" />
          <div ref={emma} className="lp-art-pip">
            <svg viewBox="0 0 200 210" width="100%" style={{ display: 'block', overflow: 'visible' }}>
              <ellipse cx="100" cy="200" rx="50" ry="7" fill="var(--color-accent-2-800)" opacity=".18" />
              <g style={{ transform: `rotate(${lean}deg)`, transformOrigin: '100px 180px', transition: 'transform .45s cubic-bezier(.3,1.4,.5,1)' }}>
                <g style={{ transformOrigin: '100px 44px', animation: 'lp-sway 2.6s ease-in-out infinite' }}>
                  <path d="M100 44 Q99 32 104 22" stroke="var(--color-accent-2-700)" strokeWidth="4" fill="none" strokeLinecap="round" />
                  <ellipse cx="94" cy="24" rx="10" ry="5.5" transform="rotate(-30 94 24)" fill="var(--color-accent-2)" />
                  <ellipse cx="113" cy="18" rx="11" ry="6" transform="rotate(25 113 18)" fill="var(--color-accent-2-600)" />
                </g>
                <ellipse cx="34" cy="128" rx="13" ry="17" transform="rotate(20 34 128)" fill="var(--color-accent-600)" />
                <ellipse cx="166" cy="126" rx="13" ry="17" transform="rotate(-20 166 126)" fill="var(--color-accent-600)" />
                <polygon points="60,146 46,182 96,154" fill="var(--color-accent)" stroke="var(--color-accent)" strokeWidth="8" strokeLinejoin="round" />
                <rect x="30" y="42" width="140" height="116" rx="54" fill="var(--color-accent)" />
                <ellipse cx="86" cy="64" rx="28" ry="10" fill="#fff" opacity=".14" />
                <g style={{ transformOrigin: '100px 94px', animation: 'lp-blink 4.6s infinite' }}>
                  <ellipse cx="76" cy="94" rx="15" ry="16" fill="#fffaf2" /><ellipse cx="124" cy="94" rx="15" ry="16" fill="#fffaf2" />
                  <g style={{ transform: `translate(${px}px,${py}px)`, transition: 'transform .18s ease-out' }}>
                    <circle cx="76" cy="95" r="8" fill="var(--color-text)" /><circle cx="79" cy="92" r="2.6" fill="#fff" />
                    <circle cx="124" cy="95" r="8" fill="var(--color-text)" /><circle cx="127" cy="92" r="2.6" fill="#fff" />
                  </g>
                </g>
                <circle cx="56" cy="118" r="9" fill="var(--color-accent-300)" opacity=".6" /><circle cx="144" cy="118" r="9" fill="var(--color-accent-300)" opacity=".6" />
                <g style={{ transformOrigin: '100px 120px', animation: talking ? 'lp-talk .22s ease-in-out infinite' : 'none' }}><path d={mouthD} fill={talking || listening ? 'var(--color-text)' : 'none'} stroke="var(--color-text)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></g>
              </g>
            </svg>
          </div>
          <div className="lp-chat" data-landing-chat>
            <div className="lp-chat-head"><span className="lp-chat-ava"><Logo size={26} /></span><b>{t('land2.chatWith')}</b></div>
            <div className="lp-chat-body" lang="en">
              {demo.map((m, i) => (
                <div key={`${shown}-${i}`} className={`lp-bub lp-bub-${m.who}`}>
                  {m.text}
                  {m.fix && <div className="lp-fix">{t('lp.try')} <b>{m.fix}</b></div>}
                </div>
              ))}
              {typing && (
                <div className="lp-bub lp-bub-ai lp-typing">
                  {[0, 0.15, 0.3].map((d) => <span key={d} style={{ animation: `lp-dot 1s ${d}s infinite` }} />)}
                </div>
              )}
            </div>
            <div className="lp-chat-pron">
              <span className="lp-chat-pron-k">{t('land2.pronScore')} · 82</span>
              <span className="lp-chat-pron-s"><span className="ok">I'd like a</span> <span className="bad">latte</span><span className="ok">, please.</span></span>
            </div>
          </div>
        </div>
      </section>

      <div className="lp-scenarios">
        <div className="lp-scenario-track">
          {[false, true].map((clone) => (
            <ul key={String(clone)} aria-hidden={clone || undefined} className={clone ? 'lp-scenario-copy' : undefined}>
              {SCENARIOS.map(([l, title]) => (
                <li key={title}><span lang="en">{title}</span><span className="tag tag-neutral">{l}</span></li>
              ))}
            </ul>
          ))}
        </div>
      </div>

      <div className="lp-band">
      <section id="how" data-reveal style={{ ...section, display: 'flex', flexDirection: 'column', gap: 40 }}>
        <div style={{ maxWidth: 620, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <p className="kicker lp-kicker">{t('lp.howKicker')}</p>
          <h2 style={h2}>{t('lp.howTitle')}</h2>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,260px),1fr))', gap: 24 }}>
          {steps.map((s) => (
            <div key={s.icon} className="lp-step lp-lift">
              <i className={`ph ph-${s.icon}`} aria-hidden />
              <h3 className="lp-step-t">{s.title}</h3>
              <p className="lp-step-d">{s.text}</p>
            </div>
          ))}
        </div>
      </section>
      </div>

      <section id="corrections" data-reveal style={{ ...section, display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,420px),1fr))', gap: 48, alignItems: 'center' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 500 }}>
          <p className="kicker lp-kicker">{t('lp.corrKicker')}</p>
          <h2 style={h2}>{t('lp.corrTitle')}</h2>
          <p style={{ margin: 0, fontSize: 17, lineHeight: 1.6 }}>{t('lp.corrText')}</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <span className="tag tag-accent" style={{ whiteSpace: 'nowrap', width: 'fit-content' }}>{t('lp.tagGrammar')}</span>
            <span className="tag tag-accent-2" style={{ whiteSpace: 'nowrap', width: 'fit-content' }}>{t('lp.tagWord')}</span>
            <span className="tag tag-neutral" style={{ whiteSpace: 'nowrap', width: 'fit-content' }}>{t('lp.tagNatural')}</span>
          </div>
        </div>
        <div className="lp-fixes" aria-hidden>
          {fixes.map((f) => (
            <div key={f.wrong} className="lp-fix-card">
              <div style={{ fontSize: 16 }}>{f.pre}<span style={{ background: 'linear-gradient(var(--color-accent),var(--color-accent)) no-repeat 0 55%', backgroundSize: '0 2px', color: 'var(--color-bad)', animation: `lp-strike 4s ${f.delay} ease-in-out infinite` }}>{f.wrong}</span>{f.post}</div>
              <div style={{ fontSize: 15, display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap', animation: `lp-fixin 4s ${f.delay} ease-out infinite` }}><b style={{ color: 'var(--color-ok-ink)' }}>→ {f.right}</b><span style={{ fontSize: 13, color: 'var(--color-muted)' }}>{f.why}</span></div>
            </div>
          ))}
        </div>
      </section>

      <section id="pron" data-reveal style={{ ...section, paddingTop: 24, display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,380px),1fr))', gap: 48, alignItems: 'center' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 500 }}>
          <p className="kicker lp-kicker">{t('land2.pronKicker')}</p>
          <h2 style={h2}>{t('land2.pronTitle')}</h2>
          <p style={{ margin: 0, fontSize: 17, lineHeight: 1.6 }}>{t('land2.pronText')}</p>
        </div>
        <div className="lp-sounds" aria-hidden>
          <div className="lp-sounds-word"><span className="ok">l</span><span className="bad">a</span><span className="warn">tt</span><span className="ok">e</span><span className="lp-sounds-ipa">/ˈlæteɪ/</span></div>
          <div className="lp-sounds-grid">
            {SOUNDS.map((x) => <span key={x.s} className={`lp-sound ${x.band}`}><span className="lp-sound-s">{x.s}</span><b>{x.n}</b></span>)}
          </div>
        </div>
      </section>

      <section id="buddies" data-reveal style={{ ...section, display: 'flex', flexDirection: 'column', gap: 28 }}>
        <div style={{ maxWidth: 640, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <p className="kicker lp-kicker">{t('lp.budKicker')}</p>
          <h2 style={h2}>{t('lp.budTitle')}</h2>
          <p style={{ margin: 0, fontSize: 17, lineHeight: 1.6 }}>{t('lp.budText')}</p>
        </div>
        <div style={{ position: 'relative', height: 150, borderRadius: 'var(--radius-lg)', background: 'var(--color-accent-2-100)', overflow: 'hidden' }} aria-hidden>
          <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 24, background: 'var(--color-accent-2-200)' }} />
          {MASCOTS.map((id) => (
            <div key={id} style={{ position: 'absolute', bottom: 14, left: 0, width: 110, animation: `lp-patrol ${PATROL[id].secs}s linear ${PATROL[id].delay}s infinite` }}>
              <Mascot id={id} size={110} moving />
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {MASCOTS.map((id) => <span key={id} className={`tag ${BUDDY_TAG[id]}`} style={{ whiteSpace: 'nowrap', width: 'fit-content', fontSize: 14, padding: '6px 14px' }}>{t(`lp.bud.${id}` as Key)}</span>)}
        </div>
      </section>

      <section id="levels" className="lp-levels" data-reveal style={section}>
        <div style={{ maxWidth: 620, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <p className="kicker lp-kicker">{t('lp.lvKicker')}</p>
          <h2 style={h2}>{t('lp.lvTitle')}</h2>
        </div>
        <ul className="lp-level-grid">
          {LEVELS.map(({ level, tone, icon }, i) => (
            <li key={level} className="lp-lv lp-lift" data-level-tone={tone} style={{ '--level-step': i } as CSSProperties}>
              <i className={`ph ph-${icon}`} aria-hidden />
              <div className="lp-lv-copy">
                <b className="lp-lv-code">{level}</b>
                <strong>{t(`level.${level}` as Key)}</strong>
                <p>{t(`lp.lv.${level}` as Key)}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <div className="lp-band">
        <section id="price" data-reveal style={{ ...section, maxWidth: 960, display: 'flex', flexDirection: 'column', gap: 28 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center', textAlign: 'center' }}>
            <p className="kicker lp-kicker">{t('land2.priceKicker')}</p>
            <h2 style={h2}>{t('land2.priceTitle')}</h2>
          </div>
          <div className="lp-plans">
            <div className="lp-plan" data-landing-plan="free">
              <b className="lp-plan-name">{t('land2.freeName')}</b>
              <span className="lp-plan-text">{t('land2.freeText')}</span>
              <button type="button" className="btn btn-primary btn-lg" onClick={open('signup')} style={{ marginTop: 'auto' }}>{t('lp.start')}</button>
            </div>
            <div className="lp-plan dark" data-landing-plan="premium">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}><b className="lp-plan-name">{t('bill.planName')}</b><span className="lp-plan-badge">{t('bill.noRenew')}</span></div>
              <ul className="lp-plan-perks">
                {(['bill.perk1', 'bill.perk2', 'bill.perk3'] as const).map((k) => <li key={k}><i className="ph ph-check" aria-hidden />{t(k)}</li>)}
              </ul>
              <span className="lp-plan-text">{t('land2.premiumText')}</span>
            </div>
          </div>
        </section>
      </div>

      <section data-reveal style={{ ...section, padding: '80px 32px 100px' }}>
        <div className="lp-cta">
          <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 18 }}>
            <h2 style={{ margin: 0, fontSize: 'clamp(36px,4.5vw,58px)', lineHeight: 1.02 }}>{t('lp.ctaTitle')}</h2>
            <p style={{ margin: 0, fontSize: 17, lineHeight: 1.55 }}>{t('lp.ctaText')}</p>
            <div><button type="button" className="btn btn-primary btn-lg" data-landing-cta onClick={open('signup')}>{t('lp.start')}</button></div>
          </div>
          <div style={{ position: 'relative', display: 'flex', justifyContent: 'center' }} aria-hidden>
            <svg viewBox="0 0 100 100" width="200" style={{ animation: 'lp-float 3s ease-in-out infinite', overflow: 'visible' }}>
              <rect x="16" y="10" width="70" height="60" rx="30" fill="var(--color-on-ink)" />
              <path d="M16 40 V86 Q16 95 25 91 L42 79 V40 Z" fill="var(--color-on-ink)" />
              <circle cx="54" cy="40" r="13" fill="var(--color-ink)" style={{ transformOrigin: '54px 40px', animation: 'lp-counter 1.1s ease-in-out infinite' }} />
            </svg>
          </div>
        </div>
      </section>

      <footer className="lp-foot" style={{ maxWidth: 1200, margin: '0 auto', padding: '24px 32px 40px', display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', fontSize: 14, color: 'var(--color-neutral-800)' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>{t('lp.rights')} <span className="ver" title={`Version ${VERSION}`} data-version>v{VERSION}</span></span>
        <div style={{ display: 'flex', gap: 20 }}><a href="#">{t('lp.privacy')}</a><a href="#">{t('lp.terms')}</a><a href="#">{t('lp.contact')}</a></div>
      </footer>

      {dialog && onLogin && (
        <div className="lp-modal" data-landing-dialog>
          <Modal title={t('lp.loginTitle')} onClose={close} width={440}>
            <Login framed={false} initialMode={dialog} onLogin={onLogin} notice={notice} />
          </Modal>
        </div>
      )}
    </div>
  )
}

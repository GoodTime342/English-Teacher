import { useEffect, useRef, useState, type CSSProperties } from 'react'
import Brand from '../ui/Brand'
import { VERSION } from '../version'
import { useI18n, type Key } from '../i18n'
import Login from '../auth/Login'
import Mascot from '../profile/Mascot'
import { MASCOTS, type MascotId } from '../profile/mascots'
import Modal from '../ui/Modal'
import { authDialogOf } from '../shell/route'
import type { MockSession } from '../auth/session'
import { useTheme } from '../ui/themeContext'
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
const SCENARIOS: [string, string][] = [['A1', 'Introducing yourself'], ['A2', 'Asking for directions'], ['B1', 'Ordering at a café'], ['B1', 'Booking a hotel'], ['B2', 'Job interview'], ['C1', 'Debating remote work'], ['A2', 'Shopping for clothes'], ['B2', 'Small talk at work'], ['C2', 'Negotiating a contract'], ['B1', 'Seeing a doctor']]
const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const
const WAVE = [0.9, 0.6, 1.1, 0.7, 1, 0.5, 0.8]
const BUDDY_TAG: Record<MascotId, string> = { pip: 'tag-accent-2', olu: 'tag-accent', fenn: 'tag-accent', tilly: 'tag-accent-2', hedgy: 'tag-neutral' }
const PATROL: Record<MascotId, { secs: number; delay: number }> = { pip: { secs: 11, delay: -3 }, olu: { secs: 16, delay: -9 }, fenn: { secs: 8, delay: -1 }, tilly: { secs: 24, delay: -12 }, hedgy: { secs: 14, delay: -6 } }

const section: CSSProperties = { maxWidth: 1200, margin: '0 auto', padding: '80px 32px' }
const h2: CSSProperties = { margin: 0, fontSize: 'clamp(34px,4vw,52px)', lineHeight: 1.05 }
const kicker: CSSProperties = { margin: 0, color: 'var(--color-accent-700)' }
const pill: CSSProperties = { borderRadius: 999, whiteSpace: 'nowrap' }

/** The landing page for people who are not signed in: what Parlavo is, and a small "Log in" in the corner that opens the sign-in card in a
 *  pop-up (every button that starts the app opens it too). `notice` (the session ended) opens it straight away. */
export default function Landing({ onLogin, notice, signedIn = false, onOpen }: { onLogin?: (s: MockSession) => void; notice?: Key | null; signedIn?: boolean; onOpen?: () => void }) {
  const { t, lang, setLang } = useI18n()
  const { theme, setPref } = useTheme()
  const [dialog, setDialog] = useState<null | 'login' | 'signup'>(signedIn ? null : (authDialogOf(window.location.pathname) ?? (notice ? 'login' : null)))
  const pushed = useRef(false) // the pop-up added an entry to the browser's history (so closing it can go back)
  const [step, setStep] = useState(0)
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
    if (!('IntersectionObserver' in window)) return
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { (e.target as HTMLElement).style.cssText += ';opacity:1;transform:none'; io.unobserve(e.target) } }), { threshold: 0.12 })
    document.querySelectorAll<HTMLElement>('[data-reveal]').forEach((el) => {
      if (el.getBoundingClientRect().top > window.innerHeight) {
        el.style.cssText += ';opacity:0;transform:translateY(40px);transition:opacity .8s ease,transform .8s cubic-bezier(.2,.8,.2,1)'
        io.observe(el)
      }
    })
    return () => io.disconnect()
  }, [])

  const onMove = (e: React.MouseEvent) => {
    const el = emma.current
    if (!el || raf.current) return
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
    { n: '1', t: t('lp.step1'), d: t('lp.step1d'), bg: 'var(--color-accent-200)', fg: 'var(--color-accent-800)', rot: -1.5 },
    { n: '2', t: t('lp.step2'), d: t('lp.step2d'), bg: 'var(--color-accent-2-200)', fg: 'var(--color-accent-2-800)', rot: 1.5 },
    { n: '3', t: t('lp.step3'), d: t('lp.step3d'), bg: 'var(--color-accent)', fg: '#fff7ea', rot: -1.5 },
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
            <a href="#buddies">{t('lp.navBuddies')}</a>
            <a href="#levels">{t('lp.navLevels')}</a>
          </nav>
          <div className="lp-corner" data-landing-corner>
            <button type="button" className="topbar-btn" data-landing-lang={lang} aria-label={t('top.lang')} title={t('top.lang')} onClick={() => setLang(lang === 'en' ? 'vi' : 'en')}><i className="ph ph-translate" /><span className="topbar-code">{lang.toUpperCase()}</span></button>
            <button type="button" className="topbar-btn" data-landing-theme aria-label={t(dark ? 'top.toLight' : 'top.toDark')} title={t(dark ? 'top.toLight' : 'top.toDark')} onClick={() => setPref(dark ? 'light' : 'dark')}><i className={`ph ${dark ? 'ph-sun' : 'ph-moon'}`} /></button>
            {signedIn ? (
              <button type="button" className="btn btn-primary" data-landing-open onClick={onOpen} style={pill}>{t('lp.open')}<i className="ph ph-arrow-right" /></button>
            ) : (
              <>
                <button type="button" className="btn btn-ghost" data-landing-login onClick={open('login')} style={{ ...pill, fontWeight: 600 }}><i className="ph ph-sign-in" />{t('lp.login')}</button>
                <button type="button" className="btn btn-primary lp-start" data-landing-start onClick={open('signup')} style={pill}>{t('lp.start')}</button>
              </>
            )}
          </div>
        </div>
      </header>

      <section style={{ ...section, padding: '56px 32px 72px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,440px),1fr))', gap: 48, alignItems: 'center' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 22, animation: 'lp-pop .7s ease-out both' }}>
          <span className="tag tag-accent-2" style={{ width: 'fit-content', whiteSpace: 'nowrap' }}>{t('lp.heroTag')}</span>
          <h1 style={{ margin: 0, fontSize: 'clamp(44px,6vw,76px)', lineHeight: 1.02 }}>{t('lp.heroTitle')}</h1>
          <p style={{ margin: 0, fontSize: 19, lineHeight: 1.55, maxWidth: 500 }}>{t('lp.heroText')}</p>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary" data-landing-test onClick={open('signup')} style={{ ...pill, padding: '14px 26px', fontSize: 16 }}>{t('lp.test')}</button>
            <a href="#how" className="btn btn-secondary" style={{ ...pill, padding: '14px 26px', fontSize: 16, textDecoration: 'none' }}>{t('lp.see')}</a>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 14, color: 'var(--color-neutral-800)' }}>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 22 }} aria-hidden>
              {WAVE.map((d, i) => <span key={i} style={{ width: 4, height: 22, borderRadius: 2, background: 'var(--color-accent)', transformOrigin: 'bottom', animation: `lp-wavebar ${d}s ease-in-out infinite` }} />)}
            </div>
            {t('lp.always')}
          </div>
        </div>

        <div style={{ position: 'relative', minHeight: 520, display: 'grid', placeItems: 'center' }} aria-hidden>
          <div style={{ position: 'absolute', width: 'min(92%,460px)', aspectRatio: '1', background: 'var(--color-accent-2-200)', animation: 'lp-blob 12s ease-in-out infinite' }} />
          <div style={{ position: 'absolute', width: 'min(110%,540px)', aspectRatio: '1', borderRadius: '50%', border: '2px dashed var(--color-accent-2-300)', animation: 'lp-spin 60s linear infinite' }} />
          <div style={{ position: 'absolute', top: '8%', left: '2%', width: 56, height: 56, borderRadius: '50%', background: 'var(--color-accent-200)', animation: 'lp-float 5s ease-in-out infinite' }} />
          <div style={{ position: 'absolute', bottom: '10%', right: '4%', width: 34, height: 34, borderRadius: '50%', background: 'var(--color-accent-2-300)', animation: 'lp-float 4s 1s ease-in-out infinite' }} />
          <div ref={emma} style={{ position: 'relative', width: 'min(70%,300px)', animation: 'lp-float 3.4s ease-in-out infinite' }}>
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
          <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', justifyContent: 'flex-start', gap: 10, padding: '4% 0', pointerEvents: 'none' }}>
            {demo.map((m, i) => (
              <div key={`${shown}-${i}`} style={{ alignSelf: m.who === 'me' ? 'flex-end' : 'flex-start', maxWidth: 'min(62%,290px)', padding: '12px 16px', borderRadius: 20, background: m.who === 'me' ? 'var(--color-accent)' : 'var(--color-surface)', color: m.who === 'me' ? '#fffaf2' : 'var(--color-text)', fontSize: 15, lineHeight: 1.45, boxShadow: 'var(--shadow-md)', animation: 'lp-pop .35s ease-out both' }}>
                {m.text}
                {m.fix && <div style={{ marginTop: 6, paddingTop: 6, borderTop: '1px dashed var(--color-accent-300)', fontSize: 13, color: 'var(--color-accent-800)' }}>{t('lp.try')} <b>{m.fix}</b></div>}
              </div>
            ))}
            {typing && (
              <div style={{ alignSelf: 'flex-start', display: 'flex', gap: 5, padding: '14px 16px', borderRadius: 20, background: 'var(--color-surface)', boxShadow: 'var(--shadow-md)' }}>
                {[0, 0.15, 0.3].map((d) => <span key={d} style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--color-accent-2-700)', animation: `lp-dot 1s ${d}s infinite` }} />)}
              </div>
            )}
          </div>
        </div>
      </section>

      <div style={{ padding: '18px 0', background: 'var(--color-accent)', overflow: 'hidden', transform: 'rotate(-1.2deg)', margin: '0 -20px' }} aria-hidden>
        <div style={{ display: 'flex', gap: 14, width: 'max-content', animation: 'lp-marq 40s linear infinite' }}>
          {[...SCENARIOS, ...SCENARIOS].map(([l, s], i) => (
            <span key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 18px', borderRadius: 999, background: 'var(--color-accent-700)', color: '#fff7ea', fontSize: 16, fontWeight: 600, whiteSpace: 'nowrap' }}>
              <span style={{ fontSize: 12, padding: '2px 8px', borderRadius: 999, background: '#fff7ea', color: 'var(--color-accent-800)' }}>{l}</span>{s}
            </span>
          ))}
        </div>
      </div>

      <section id="how" data-reveal style={{ ...section, padding: '110px 32px 40px', display: 'flex', flexDirection: 'column', gap: 40 }}>
        <div style={{ maxWidth: 620, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h6 style={kicker}>{t('lp.howKicker')}</h6>
          <h2 style={h2}>{t('lp.howTitle')}</h2>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,260px),1fr))', gap: 24 }}>
          {steps.map((s) => (
            <div key={s.n} className="card elev-sm lp-lift" style={{ padding: 28, gap: 14, borderRadius: 'var(--radius-lg)', ['--lp-rot' as string]: `${s.rot}deg` }}>
              <div style={{ width: 64, height: 64, borderRadius: '50%', background: s.bg, display: 'grid', placeItems: 'center', fontFamily: 'var(--font-heading)', fontSize: 30, color: s.fg }}>{s.n}</div>
              <div className="card-title" style={{ fontSize: 22 }}>{s.t}</div>
              <div className="card-body" style={{ color: 'var(--color-text)' }}>{s.d}</div>
            </div>
          ))}
        </div>
      </section>

      <section id="corrections" data-reveal style={{ ...section, display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,420px),1fr))', gap: 48, alignItems: 'center' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 500 }}>
          <h6 style={kicker}>{t('lp.corrKicker')}</h6>
          <h2 style={h2}>{t('lp.corrTitle')}</h2>
          <p style={{ margin: 0, fontSize: 17, lineHeight: 1.6 }}>{t('lp.corrText')}</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <span className="tag tag-accent" style={{ whiteSpace: 'nowrap', width: 'fit-content' }}>{t('lp.tagGrammar')}</span>
            <span className="tag tag-accent-2" style={{ whiteSpace: 'nowrap', width: 'fit-content' }}>{t('lp.tagWord')}</span>
            <span className="tag tag-neutral" style={{ whiteSpace: 'nowrap', width: 'fit-content' }}>{t('lp.tagNatural')}</span>
          </div>
        </div>
        <div style={{ position: 'relative', padding: 36, borderRadius: 'var(--radius-lg)', background: 'var(--color-accent-100)', display: 'flex', flexDirection: 'column', gap: 14, overflow: 'hidden' }} aria-hidden>
          <div style={{ position: 'absolute', right: -70, top: -70, width: 220, height: 220, borderRadius: '50%', background: 'var(--color-accent-200)' }} />
          {fixes.map((f) => (
            <div key={f.wrong} style={{ position: 'relative', background: 'var(--color-surface)', borderRadius: 20, padding: '16px 20px', boxShadow: 'var(--shadow-sm)', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 16 }}>{f.pre}<span style={{ background: 'linear-gradient(var(--color-accent),var(--color-accent)) no-repeat 0 55%', backgroundSize: '0 2px', color: 'var(--color-neutral-800)', animation: `lp-strike 4s ${f.delay} ease-in-out infinite` }}>{f.wrong}</span>{f.post}</div>
              <div style={{ fontSize: 15, display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap', animation: `lp-fixin 4s ${f.delay} ease-out infinite` }}><b style={{ color: 'var(--color-accent-800)' }}>→ {f.right}</b><span style={{ fontSize: 13, color: 'var(--color-neutral-800)' }}>{f.why}</span></div>
            </div>
          ))}
        </div>
      </section>

      <section id="buddies" data-reveal style={{ ...section, display: 'flex', flexDirection: 'column', gap: 28 }}>
        <div style={{ maxWidth: 640, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h6 style={kicker}>{t('lp.budKicker')}</h6>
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

      <section id="levels" data-reveal style={{ ...section, display: 'flex', flexDirection: 'column', gap: 32 }}>
        <div style={{ maxWidth: 620, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h6 style={kicker}>{t('lp.lvKicker')}</h6>
          <h2 style={h2}>{t('lp.lvTitle')}</h2>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,170px),1fr))', gap: 14, alignItems: 'end' }}>
          {LEVELS.map((l, i) => (
            <div key={l} className="lp-lift" style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 20, borderRadius: 'var(--radius-lg)', background: i < 2 ? 'var(--color-accent-2-200)' : i < 4 ? 'var(--color-accent-200)' : i < 5 ? 'var(--color-accent)' : 'var(--color-accent-2-700)', color: i < 4 ? 'var(--color-text)' : '#fff7ea', minHeight: 170 + i * 26, justifyContent: 'flex-end' }}>
              <span style={{ fontFamily: 'var(--font-heading)', fontSize: 40, lineHeight: 1 }}>{l}</span>
              <span style={{ fontSize: 15, fontWeight: 600 }}>{t(`level.${l}` as Key)}</span>
              <span style={{ fontSize: 14, lineHeight: 1.4 }}>{t(`lp.lv.${l}` as Key)}</span>
            </div>
          ))}
        </div>
      </section>

      <section data-reveal style={{ ...section, padding: '60px 32px 100px' }}>
        <div style={{ position: 'relative', overflow: 'hidden', borderRadius: 48, background: 'var(--color-accent-2-700)', color: '#fff7ea', padding: '64px 56px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,360px),1fr))', gap: 32, alignItems: 'center' }}>
          <div style={{ position: 'absolute', left: -80, bottom: -120, width: 320, height: 320, borderRadius: '50%', background: 'var(--color-accent-2-600)', animation: 'lp-float 7s ease-in-out infinite' }} />
          <div style={{ position: 'absolute', right: '30%', top: -60, width: 140, height: 140, borderRadius: '50%', background: 'var(--color-accent-2-800)', animation: 'lp-float 6s 1s ease-in-out infinite' }} />
          <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 18 }}>
            <h2 style={{ margin: 0, fontSize: 'clamp(36px,4.5vw,58px)', lineHeight: 1.02, color: '#fff7ea' }}>{t('lp.ctaTitle')}</h2>
            <p style={{ margin: 0, fontSize: 17, lineHeight: 1.55, color: '#fff7ea' }}>{t('lp.ctaText')}</p>
            <div><button type="button" className="btn" data-landing-cta onClick={open('signup')} style={{ ...pill, padding: '14px 26px', fontSize: 16, background: '#fff7ea', color: 'var(--color-accent-2-900)' }}>{t('lp.start')}</button></div>
          </div>
          <div style={{ position: 'relative', display: 'flex', justifyContent: 'center' }} aria-hidden>
            <svg viewBox="0 0 100 100" width="200" style={{ animation: 'lp-float 3s ease-in-out infinite', overflow: 'visible' }}>
              <rect x="16" y="10" width="70" height="60" rx="30" fill="#fff7ea" />
              <path d="M16 40 V86 Q16 95 25 91 L42 79 V40 Z" fill="#fff7ea" />
              <circle cx="54" cy="40" r="13" fill="var(--color-accent-2-700)" style={{ transformOrigin: '54px 40px', animation: 'lp-counter 1.1s ease-in-out infinite' }} />
            </svg>
          </div>
        </div>
      </section>

      <footer style={{ maxWidth: 1200, margin: '0 auto', padding: '0 32px 40px', display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', fontSize: 14, color: 'var(--color-neutral-800)' }}>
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

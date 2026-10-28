import { useEffect, useState, type FormEvent } from 'react'
import { authConfig, type AuthConfig } from './auth'
import EmailForm from './EmailForm'
import GoogleButton from './GoogleButton'
import { useI18n, type Key } from './i18n'
import LangSwitch from './LangSwitch'
import Brand from './Brand'
import { isEmail, nameFromEmail, type MockSession } from './session'
import type { SignIn } from './auth'

type Mode = 'login' | 'signup'

/** Mock login screen: validates the form shape only and never contacts a server. */
export default function Login({ onLogin, notice, framed = true, initialMode = 'login' }: { onLogin: (s: MockSession) => void; notice?: Key | null; framed?: boolean; initialMode?: Mode }) {
  const { t } = useI18n()
  const [cfg, setCfg] = useState<AuthConfig | null>(null) // null until the API has said whether Google sign-in is set up
  useEffect(() => {
    authConfig().then(setCfg)
  }, [])
  const [mode, setMode] = useState<Mode>(initialMode)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [errors, setErrors] = useState<Partial<Record<'name' | 'email' | 'password', Key>>>({})

  function submit(e: FormEvent) {
    e.preventDefault()
    const next: typeof errors = {}
    if (mode === 'signup' && !name.trim()) next.name = 'login.errName'
    if (!isEmail(email)) next.email = 'login.errEmail'
    if (password.length < 6) next.password = 'login.errPassword'
    setErrors(next)
    if (Object.keys(next).length) return
    onLogin({ email: email.trim(), name: mode === 'signup' ? name.trim() : nameFromEmail(email.trim()), guest: false })
  }

  const switchMode = () => (setMode(mode === 'login' ? 'signup' : 'login'), setErrors({}))
  const field = (id: 'name' | 'email' | 'password', label: Key, input: React.ReactNode) => (
    <div className="field">
      <label htmlFor={id}>{t(label)}</label>
      {input}
      {errors[id] && <div role="alert" style={{ color: 'var(--color-danger)', fontSize: 12, marginTop: 4 }}>{t(errors[id]!)}</div>}
    </div>
  )

  // framed: a page of its own; not framed: just the card, to sit in a pop-up over the landing page
  const frame = (card: React.ReactNode) => framed ? (
    <div className="theme-root">
      <div className="shell" style={{ flexDirection: 'column', alignItems: 'center', padding: '24px 16px' }}>
        <div style={{ alignSelf: 'flex-end' }}><LangSwitch /></div>
        {card}
      </div>
    </div>
  ) : card

  if (cfg === null) {
    return frame(<div className="card elev-md login-card" data-login-loading><Brand large style={{ padding: 0 }} /><p role="status" style={{ color: 'var(--color-neutral-400)', margin: 0 }}>{t('login.loading')}</p></div>)
  }

  // Accounts are on: Google (when set up), an email and password, or a guest. The demo form below is only for when the API cannot
  // be reached, or when neither kind of account is set up.
  const finish = (r: SignIn) => onLogin({ email: r.user.account?.email ?? '', name: r.user.name, guest: false, account: true })
  if (cfg.password_login) {
    return frame(
      <div className="card elev-md login-card" data-login-account {...(cfg.google_client_id ? { 'data-login-google': '' } : {})}>
        <Brand large style={{ padding: 0 }} />
        <div>
          <h2 style={{ margin: '4px 0 6px' }}>{t(mode === 'login' ? 'login.welcome' : 'login.createTitle')}</h2>
          <p style={{ color: 'var(--color-neutral-400)', margin: 0 }}>{t('login.sub')}</p>
        </div>
        {notice && <div role="status" data-login-notice style={{ fontSize: 13, color: 'var(--color-accent-300)' }}>{t(notice)}</div>}
        {cfg.google_client_id && (
          <>
            <GoogleButton clientId={cfg.google_client_id} onSignedIn={finish} />
            <div className="divider"><span>{t('login.orEmail')}</span></div>
          </>
        )}
        <EmailForm key={mode} mode={mode} askName={mode === 'signup'} canReset={cfg.email_confirmation} onDone={finish} />
        <div style={{ textAlign: 'center', fontSize: 13 }}>
          <span style={{ color: 'var(--color-neutral-400)' }}>{t(mode === 'login' ? 'login.noAccount' : 'login.haveAccount')} </span>
          <button type="button" className="btn btn-ghost" data-ef-switch onClick={() => setMode(mode === 'login' ? 'signup' : 'login')} style={{ padding: '2px 6px', fontSize: 13 }}>{t(mode === 'login' ? 'login.signupLink' : 'login.loginLink')}</button>
        </div>
        <div className="divider"><span>{t('login.or')}</span></div>
        <button className="btn btn-secondary" type="button" data-guest onClick={() => onLogin({ email: '', name: '', guest: true })}>{t('login.guest')}</button>
      </div>,
    )
  }

  // Google sign-in is set up and email accounts are off: Google, or a guest.
  if (cfg.google_client_id) {
    return frame(
      <div className="card elev-md login-card" data-login-google>
        <Brand large style={{ padding: 0 }} />
        <div>
          <h2 style={{ margin: '4px 0 6px' }}>{t('login.welcome')}</h2>
          <p style={{ color: 'var(--color-neutral-400)', margin: 0 }}>{t('login.sub')}</p>
        </div>
        {notice && <div role="status" data-login-notice style={{ fontSize: 13, color: 'var(--color-accent-300)' }}>{t(notice)}</div>}
        <GoogleButton clientId={cfg.google_client_id} onSignedIn={finish} />
        <div className="divider"><span>{t('login.or')}</span></div>
        <button className="btn btn-secondary" type="button" data-guest onClick={() => onLogin({ email: '', name: '', guest: true })}>{t('login.guest')}</button>
        <p className="card-meta" style={{ margin: 0, lineHeight: 1.5 }}>{t('login.googleNote')}</p>
      </div>,
    )
  }

  return frame(
        <form className="card elev-md login-card" onSubmit={submit} noValidate>
          <Brand large style={{ padding: 0 }} />
          <div>
            <h2 style={{ margin: '4px 0 6px' }}>{t(mode === 'login' ? 'login.welcome' : 'login.createTitle')}</h2>
            <p style={{ color: 'var(--color-neutral-400)', margin: 0 }}>{t('login.sub')}</p>
          </div>

          {mode === 'signup' && field('name', 'login.name', <input id="name" className="input" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />)}
          {field('email', 'login.email', <input id="email" className="input" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} />)}
          {field(
            'password',
            'login.password',
            <div style={{ position: 'relative' }}>
              <input id="password" className="input" type={show ? 'text' : 'password'} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} style={{ paddingRight: 44 }} />
              <button type="button" className="btn btn-ghost pw-toggle" aria-label={t(show ? 'login.hidePw' : 'login.showPw')} onClick={() => setShow(!show)}>
                <i className={`ph ${show ? 'ph-eye-slash' : 'ph-eye'}`} />
              </button>
            </div>,
          )}

          <button className="btn btn-primary" type="submit" style={{ minHeight: 42 }}>{t(mode === 'login' ? 'login.submitLogin' : 'login.submitSignup')}</button>

          <div className="divider"><span>{t('login.or')}</span></div>
          <button className="btn btn-secondary" type="button" onClick={() => onLogin({ email: '', name: '', guest: true })}>{t('login.guest')}</button>

          <div style={{ textAlign: 'center', fontSize: 13 }}>
            <span style={{ color: 'var(--color-neutral-400)' }}>{t(mode === 'login' ? 'login.noAccount' : 'login.haveAccount')} </span>
            <button type="button" className="btn btn-ghost" onClick={switchMode} style={{ padding: '2px 6px', fontSize: 13 }}>{t(mode === 'login' ? 'login.signupLink' : 'login.loginLink')}</button>
          </div>
          <p className="card-meta" style={{ margin: 0, lineHeight: 1.5 }}>{t('login.demoNote')}</p>
        </form>,
  )
}

import { useState, type FormEvent } from 'react'
import { useI18n, type Key } from './i18n'
import LangSwitch from './LangSwitch'
import { isEmail, nameFromEmail, type MockSession } from './session'

type Mode = 'login' | 'signup'

/** Mock login screen: validates the form shape only and never contacts a server. */
export default function Login({ onLogin }: { onLogin: (s: MockSession) => void }) {
  const { t } = useI18n()
  const [mode, setMode] = useState<Mode>('login')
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

  return (
    <div className="theme-root">
      <div className="shell" style={{ flexDirection: 'column', alignItems: 'center', padding: '24px 16px' }}>
        <div style={{ alignSelf: 'flex-end' }}><LangSwitch /></div>
        <form className="card elev-md login-card" onSubmit={submit} noValidate>
          <div className="brand" style={{ padding: 0 }}><i className="ph ph-waveform" />Talkwise</div>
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
              <button type="button" className="btn btn-ghost" aria-label={t(show ? 'login.hidePw' : 'login.showPw')} onClick={() => setShow(!show)} style={{ position: 'absolute', right: 4, top: 0, bottom: 0, margin: 'auto 0', height: 32, width: 36, padding: 0 }}>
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
        </form>
      </div>
    </div>
  )
}

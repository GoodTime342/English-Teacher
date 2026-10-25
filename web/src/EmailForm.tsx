import { useId, useState, type FormEvent } from 'react'
import { loginWithEmail, registerWithEmail, signInProblem, type SignIn } from './auth'
import { useI18n, type Key } from './i18n'
import { isEmail } from './session'

type Errors = Partial<Record<'name' | 'email' | 'password', Key>>

/** Sign in with an email and password, or make an account. A guest who signs up keeps their progress. `onDone` gets the API's answer. */
export default function EmailForm({ mode, askName = false, onDone }: { mode: 'login' | 'signup'; askName?: boolean; onDone: (r: SignIn) => void }) {
  const { t } = useI18n()
  const id = useId()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Errors>({})
  const [problem, setProblem] = useState<Key | null>(null)
  const signup = mode === 'signup'

  async function submit(e: FormEvent) {
    e.preventDefault()
    const next: Errors = {}
    if (signup && askName && !name.trim()) next.name = 'login.errName'
    if (!isEmail(email)) next.email = 'login.errEmail'
    if (signup ? password.length < 8 : password.length === 0) next.password = 'login.errWeak'
    setErrors(next)
    setProblem(null)
    if (Object.keys(next).length) return
    setBusy(true)
    try {
      onDone(await (signup ? registerWithEmail(email.trim(), password, name.trim()) : loginWithEmail(email.trim(), password)))
    } catch (err) {
      setProblem(signInProblem(err))
      setBusy(false)
    }
  }

  const field = (key: 'name' | 'email' | 'password', label: Key, input: React.ReactNode) => (
    <div className="field">
      <label htmlFor={`${id}-${key}`}>{t(label)}</label>
      {input}
      {errors[key] && <div role="alert" data-ef-error={key} style={{ color: 'var(--color-danger)', fontSize: 12, marginTop: 4 }}>{t(errors[key]!)}</div>}
    </div>
  )

  return (
    <form data-email-form={mode} onSubmit={submit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {signup && askName && field('name', 'login.name', <input id={`${id}-name`} data-ef="name" className="input" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />)}
      {field('email', 'login.email', <input id={`${id}-email`} data-ef="email" className="input" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} />)}
      {field(
        'password',
        'login.password',
        <div style={{ position: 'relative' }}>
          <input id={`${id}-password`} data-ef="password" className="input" type={show ? 'text' : 'password'} autoComplete={signup ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} style={{ paddingRight: 44 }} />
          <button type="button" className="btn btn-ghost pw-toggle" aria-label={t(show ? 'login.hidePw' : 'login.showPw')} onClick={() => setShow(!show)}>
            <i className={`ph ${show ? 'ph-eye-slash' : 'ph-eye'}`} />
          </button>
        </div>,
      )}
      {signup && <div className="card-meta" data-ef-hint>{t('login.pwHint')}</div>}
      {problem && <div role="alert" data-ef-problem style={{ fontSize: 13, color: 'var(--color-danger)' }}>{t(problem)}</div>}
      <button className="btn btn-primary" type="submit" data-ef-submit disabled={busy} style={{ minHeight: 42 }}>{t(signup ? 'login.submitSignup' : 'login.submitLogin')}</button>
      <p className="card-meta" data-ef-note style={{ margin: 0, lineHeight: 1.5 }}>{t(signup ? 'login.signupNote' : 'login.loginNote')}</p>
    </form>
  )
}

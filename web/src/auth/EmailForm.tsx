import { useId, useState, type FormEvent } from 'react'
import { AuthApiError, forgotPassword, loginWithEmail, registerWithEmail, resendConfirmation, signInProblem, type SignIn } from './auth'
import { useI18n, type Key } from '../i18n'
import Req from '../ui/Req'
import EmailInput from './EmailInput'
import { expandEmail } from './gmailHint'
import { isEmail } from './session'

type Errors = Partial<Record<'name' | 'email' | 'password', Key>>

/** Sign in with an email and password, or make an account. A guest who signs up keeps their progress. `onDone` gets the API's answer. */
export default function EmailForm({ mode, askName = false, canReset = false, claimGuest = false, onDone }: { mode: 'login' | 'signup'; askName?: boolean; canReset?: boolean; /** the guest profile of this device becomes the account (a guest saving their progress); else a new account */ claimGuest?: boolean; onDone: (r: SignIn) => void }) {
  const { t, lang } = useI18n()
  const id = useId()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Errors>({})
  const [problem, setProblem] = useState<Key | null>(null)
  const [unconfirmed, setUnconfirmed] = useState(false) // the right password, but the address was never confirmed: it can be sent again
  const [resent, setResent] = useState(false)
  const [view, setView] = useState<'form' | 'forgot'>('form') // 'forgot': ask for the link that chooses a new password
  const [sent, setSent] = useState(false)
  const signup = mode === 'signup'

  async function submit(e: FormEvent) {
    e.preventDefault()
    const next: Errors = {}
    if (signup && askName && !name.trim()) next.name = 'login.errName'
    const address = expandEmail(email) // a bare name means @gmail.com
    setEmail(address)
    if (!isEmail(address)) next.email = 'login.errEmail'
    if (signup ? password.length < 8 : password.length === 0) next.password = 'login.errWeak'
    setErrors(next)
    setProblem(null)
    setUnconfirmed(false)
    setResent(false)
    if (Object.keys(next).length) return
    setBusy(true)
    try {
      onDone(await (signup ? registerWithEmail(address, password, name.trim(), lang, claimGuest) : loginWithEmail(address, password)))
    } catch (err) {
      setUnconfirmed(err instanceof AuthApiError && err.code === 'email_unconfirmed')
      setProblem(signInProblem(err))
      setBusy(false)
    }
  }

  async function sendAgain() {
    setBusy(true)
    try {
      await resendConfirmation(lang, expandEmail(email), password)
      setResent(true)
      setProblem(null)
    } catch (err) {
      setProblem(signInProblem(err))
    } finally {
      setBusy(false)
    }
  }

  async function forgot(e: FormEvent) {
    e.preventDefault()
    const address = expandEmail(email)
    setEmail(address)
    if (!isEmail(address)) return setErrors({ email: 'login.errEmail' })
    setErrors({})
    setBusy(true)
    setProblem(null)
    try {
      await forgotPassword(address, lang)
      setSent(true)
    } catch (err) {
      setProblem(err instanceof AuthApiError && err.code === 'email_off' ? 'em.errOff' : err instanceof AuthApiError && err.code === 'rate_limited' ? 'login.googleRate' : 'em.errGeneric')
    } finally {
      setBusy(false)
    }
  }

  const field = (key: 'name' | 'email' | 'password', label: Key, input: React.ReactNode) => (
    <div className="field">
      <label htmlFor={`${id}-${key}`}>{t(label)}<Req /></label>
      {input}
      {errors[key] && <div role="alert" data-ef-error={key} style={{ color: 'var(--color-danger)', fontSize: 12, marginTop: 4 }}>{t(errors[key]!)}</div>}
    </div>
  )

  if (view === 'forgot') {
    return (
      <form data-email-form="forgot" onSubmit={forgot} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ fontSize: 16, fontWeight: 500 }}>{t('em.forgotTitle')}</div>
        {sent ? <div role="status" data-ef-forgot-sent style={{ fontSize: 14, lineHeight: 1.5 }}>{t('em.forgotSent')}</div> : (
          <>
            <div className="card-meta">{t('em.forgotSub')}</div>
            {field('email', 'login.email', <EmailInput id={`${id}-email`} autoFocus value={email} onChange={setEmail} />)}
            {problem && <div role="alert" data-ef-problem style={{ fontSize: 13, color: 'var(--color-danger)' }}>{t(problem)}</div>}
            <button className="btn btn-primary" type="submit" data-ef-forgot-send disabled={busy} style={{ minHeight: 42 }}>{t(busy ? 'em.sending' : 'em.send')}</button>
          </>
        )}
        <button type="button" className="btn btn-ghost" data-ef-forgot-back onClick={() => (setView('form'), setSent(false), setProblem(null))} style={{ alignSelf: 'flex-start', padding: '2px 6px', fontSize: 13 }}>{t('em.backToLogin')}</button>
      </form>
    )
  }

  return (
    <form data-email-form={mode} onSubmit={submit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {signup && askName && field('name', 'login.name', <input id={`${id}-name`} data-ef="name" className="input" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />)}
      {field('email', 'login.email', <EmailInput id={`${id}-email`} value={email} onChange={setEmail} />)}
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
      {unconfirmed && !resent && <button type="button" className="btn btn-secondary" data-ef-resend disabled={busy} onClick={sendAgain}>{t('em.resend')}</button>}
      {resent && <div role="status" data-ef-resent style={{ fontSize: 13, color: 'var(--color-accent-300)' }}>{t('em.resent')}</div>}
      <button className="btn btn-primary" type="submit" data-ef-submit disabled={busy} style={{ minHeight: 42 }}>{t(signup ? 'login.submitSignup' : 'login.submitLogin')}</button>
      {!signup && canReset && <button type="button" className="btn btn-ghost" data-ef-forgot onClick={() => (setView('forgot'), setProblem(null), setErrors({}))} style={{ alignSelf: 'flex-start', padding: '2px 6px', fontSize: 13 }}>{t('em.forgotLink')}</button>}
    </form>
  )
}

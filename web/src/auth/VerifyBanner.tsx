import { useState, type FormEvent } from 'react'
import { AuthApiError, changeEmail, resendConfirmation } from './auth'
import { useI18n, type Key } from '../i18n'
import { expandEmail } from './gmailHint'
import { isEmail } from './session'
import type { User } from '../types'

/** A line above the page for an account made with an email and password whose address was never confirmed: a link was sent, it can be sent again,
 *  and a wrong address (a typo) can be changed. An account whose address went to its real owner (POST /auth/reset) has none: it is asked for one. It is not shown when mail is not set up on the server (the account then counts as confirmed). */
export default function VerifyBanner({ user, onUser }: { user: User; onUser: (u: User) => void }) {
  const { t, lang } = useI18n()
  const [sent, setSent] = useState(false)
  const [changing, setChanging] = useState(false)
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<Key | null>(null)
  const account = user.account
  if (!account || account.provider !== 'password' || account.verified !== false) return null

  async function again() {
    setBusy(true)
    setProblem(null)
    try {
      await resendConfirmation(lang)
      setSent(true)
    } catch (err) {
      setProblem(err instanceof AuthApiError && err.code === 'rate_limited' ? 'login.googleRate' : 'em.errGeneric')
    } finally {
      setBusy(false)
    }
  }
  async function change(e: FormEvent) {
    e.preventDefault()
    const address = expandEmail(email) // a bare name means @gmail.com
    if (!isEmail(address)) return setProblem('login.errEmail')
    setBusy(true)
    setProblem(null)
    try {
      const r = await changeEmail(address, lang)
      onUser(r.user)
      setChanging(false)
      setSent(true)
    } catch (err) {
      setProblem(err instanceof AuthApiError && err.code === 'email_taken' ? 'login.errTaken' : err instanceof AuthApiError && err.code === 'invalid_email' ? 'login.errEmail' : 'em.errGeneric')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div data-verify-banner role="status" className="card verify-banner" style={{ flexDirection: 'column', gap: 8, padding: '10px 14px', marginBottom: 16, borderRadius: 14, border: '1px solid var(--color-accent)', fontSize: 14, lineHeight: 1.45 }}>
      <div>{!account.email ? t('em.bannerLost') : sent ? t('em.bannerSent', { email: account.email }) : t('em.bannerText', { email: account.email })}</div>
      {changing || !account.email ? (
        <form onSubmit={change} noValidate style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input data-banner-email className="input" type="email" autoComplete="email" autoFocus value={email} placeholder={t('em.changeLabel')} aria-label={t('em.changeLabel')} onChange={(e) => setEmail(e.target.value)} style={{ flex: '1 1 220px', maxWidth: 320 }} />
          <button type="submit" className="btn btn-primary" data-banner-save disabled={busy}>{t('em.changeSave')}</button>
          {account.email && <button type="button" className="btn btn-ghost" onClick={() => (setChanging(false), setProblem(null))}>{t('em.changeCancel')}</button>}
        </form>
      ) : (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary" data-banner-resend disabled={busy} onClick={again}>{t('em.bannerResend')}</button>
          <button type="button" className="btn btn-ghost" data-banner-change onClick={() => (setChanging(true), setSent(false), setProblem(null))}>{t('em.bannerChange')}</button>
        </div>
      )}
      {problem && <div role="alert" data-banner-problem style={{ color: 'var(--color-danger)', fontSize: 13 }}>{t(problem)}</div>}
    </div>
  )
}

import { useEffect, useState, type FormEvent } from 'react'
import { AuthApiError, checkResetLink, resetPassword, verifyEmail } from './auth'
import Brand from '../ui/Brand'
import { useI18n, type Key } from '../i18n'
import Req from '../ui/Req'
import LangSwitch from '../ui/LangSwitch'
import type { EmailLink } from '../shell/route'

type State = 'working' | 'bad' | 'form' | 'done'

/** The page a link from an email opens: /verify confirms the address, /reset chooses a new password. It works whether or not anybody is signed in,
 *  and takes the token out of the address bar at once. `onDone(login)` goes on to the app, or to the sign-in when `login`. */
export default function EmailLinkPage({ link, onDone }: { link: EmailLink; onDone: (login: boolean) => void }) {
  const { t } = useI18n()
  const [state, setState] = useState<State>('working')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [show, setShow] = useState(false)
  const [problem, setProblem] = useState<Key | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    window.history.replaceState(null, '', window.location.pathname) // the token is not kept in the address bar, the history or what a page sends on
    let live = true
    if (link.kind === 'verify') verifyEmail(link.token).then(() => live && setState('done'), () => live && setState('bad'))
    else checkResetLink(link.token).then((ok) => live && setState(ok ? 'form' : 'bad'), () => live && setState('bad'))
    return () => { live = false }
  }, [link])

  async function save(e: FormEvent) {
    e.preventDefault()
    if (password.length < 8) return setProblem('login.errWeak')
    if (password !== again) return setProblem('em.mismatch')
    setBusy(true)
    setProblem(null)
    try {
      await resetPassword(link.token, password)
      setState('done')
    } catch (err) {
      const code = err instanceof AuthApiError ? err.code : ''
      if (code === 'invalid_token') setState('bad')
      else setProblem(code === 'weak_password' ? 'login.errWeak' : 'em.errGeneric')
    } finally {
      setBusy(false)
    }
  }

  const verify = link.kind === 'verify'
  return (
    <div className="theme-root">
      <div className="shell" style={{ flexDirection: 'column', alignItems: 'center', padding: '24px 16px' }}>
        <div style={{ alignSelf: 'flex-end' }}><LangSwitch /></div>
        <div className="card elev-md login-card" data-email-link={link.kind} data-state={state}>
          <Brand large style={{ padding: 0 }} />
          {state === 'working' && <p role="status" className="card-meta" style={{ margin: 0 }}>{t('em.confirming')}</p>}
          {state === 'bad' && (
            <>
              <h2 style={{ margin: 0 }}>{t('em.linkBadTitle')}</h2>
              <p style={{ margin: 0 }}>{t('em.linkBadText')}</p>
              <button type="button" className="btn btn-primary" data-link-continue onClick={() => onDone(!verify)}>{t(verify ? 'em.continue' : 'em.newLink')}</button>
            </>
          )}
          {state === 'form' && (
            <form onSubmit={save} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h2 style={{ margin: 0 }}>{t('em.resetTitle')}</h2>
              <div className="field">
                <label htmlFor="np">{t('em.newPassword')}<Req /></label>
                <div style={{ position: 'relative' }}>
                  <input id="np" data-link-password className="input" type={show ? 'text' : 'password'} autoComplete="new-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} style={{ paddingRight: 44 }} />
                  <button type="button" className="btn btn-ghost pw-toggle" aria-label={t(show ? 'login.hidePw' : 'login.showPw')} onClick={() => setShow(!show)}><i className={`ph ${show ? 'ph-eye-slash' : 'ph-eye'}`} /></button>
                </div>
              </div>
              <div className="field">
                <label htmlFor="np2">{t('em.again')}<Req /></label>
                <input id="np2" data-link-again className="input" type={show ? 'text' : 'password'} autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
              </div>
              <div className="card-meta">{t('login.pwHint')}</div>
              {problem && <div role="alert" data-link-problem style={{ color: 'var(--color-danger)', fontSize: 13 }}>{t(problem)}</div>}
              <button type="submit" className="btn btn-primary" data-link-save disabled={busy} style={{ minHeight: 42 }}>{t('em.save')}</button>
            </form>
          )}
          {state === 'done' && (
            <>
              <h2 style={{ margin: 0 }}><i className="ph ph-check-circle" style={{ color: 'var(--color-accent)', marginRight: 8 }} />{t(verify ? 'em.confirmedTitle' : 'em.resetTitle')}</h2>
              <p data-link-done style={{ margin: 0 }}>{t(verify ? 'em.confirmedText' : 'em.resetDone')}</p>
              <button type="button" className="btn btn-primary" data-link-continue onClick={() => onDone(!verify)}>{t(verify ? 'em.continue' : 'em.toLogin')}</button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

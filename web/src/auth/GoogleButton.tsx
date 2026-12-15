import { useEffect, useRef, useState } from 'react'
import { useLatest } from '../ui/hooks'
import { fetchNonce, signInProblem, signInWithGoogle, type SignIn } from './auth'
import { loadGoogle } from './google'
import { useI18n, type Key } from '../i18n'
import { useTheme } from '../ui/themeContext'
import './auth.css'

/** Google's "Continue with Google" button. A credential it hands back goes to our API; `onSignedIn` gets the result. */
export default function GoogleButton({ clientId, claimGuest = false, onSignedIn }: { clientId: string; /** the guest profile of this device becomes the account (a guest saving their progress); else a new account */ claimGuest?: boolean; onSignedIn: (r: SignIn) => void }) {
  const { t, lang } = useI18n()
  const claim = useLatest(claimGuest)
  const { theme } = useTheme()
  const box = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'blocked'>('loading')
  const [problem, setProblem] = useState<Key | null>(null)
  const [again, setAgain] = useState(0) // a new nonce and a new button, after a sign-in that did not work
  const done = useLatest(onSignedIn)

  useEffect(() => {
    let live = true
    let observer: ResizeObserver | undefined
    ;(async () => {
      try {
        const google = await loadGoogle()
        const nonce = await fetchNonce() // the credential Google returns is only good for this one
        if (!live || !box.current) return
        google.initialize({
          client_id: clientId,
          nonce,
          ux_mode: 'popup',
          auto_select: false,
          callback: async ({ credential }) => {
            setProblem(null)
            try {
              done.current(await signInWithGoogle(credential, claim.current))
            } catch (err) {
              setProblem(signInProblem(err))
              setAgain((n) => n + 1)
            }
          },
        })
        const button = box.current
        let width = 0
        const render = () => {
          const available = Math.floor(button.getBoundingClientRect().width)
          if (available < 1 || available === width) return
          width = available
          button.replaceChildren()
          google.renderButton(button, { type: 'standard', theme: theme === 'light' ? 'outline' : 'filled_black', size: 'large', text: width < 300 ? 'signin_with' : 'continue_with', shape: 'pill', width, locale: lang === 'vi' ? 'vi' : 'en' })
        }
        render()
        if (typeof ResizeObserver !== 'undefined') {
          observer = new ResizeObserver(render)
          observer.observe(button)
        }
        setState('ready')
      } catch {
        if (live) setState('blocked')
      }
    })()
    return () => {
      live = false
      observer?.disconnect()
    }
  }, [clientId, theme, lang, again, done, claim])

  return (
    <div data-google className="google-auth">
      <div ref={box} data-google-button className="google-button" />
      {state === 'loading' && <div role="status" className="auth-hint">{t('login.googleLoading')}</div>}
      {state === 'blocked' && <div role="alert" data-google-blocked className="auth-note bad">{t('login.googleBlocked')}</div>}
      {problem && <div role="alert" data-google-problem className="auth-note bad">{t(problem)}</div>}
    </div>
  )
}

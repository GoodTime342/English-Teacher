// Talking to the API about who is signed in. Signing in with Google works like this: the page asks for a one-time nonce, gives
// it to Google's button, gets back a signed credential for that nonce, and sends the credential here; the API checks it and starts
// a session, kept in an HttpOnly cookie the page cannot read (so it is not in this file). See api/app/services/auth.py.
import { BASE, deviceId } from '../backend'
import { AuthApiError } from './authProblems'
import type { Lang } from '../i18n'
import type { User } from '../types'

export { AuthApiError, signInProblem } from './authProblems'

export type AuthConfig = { google_client_id: string | null; password_login: boolean; email_confirmation: boolean } // password_login: accounts with an email and password are on; email_confirmation: the server can send email (an address is confirmed, a password can be reset)
type AuthAvailability = AuthConfig & { offline?: true }
export type SignIn = { user: User; how: 'login' | 'claimed' | 'created' }

async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const r = await fetch(BASE + path, {
    method: init.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', 'X-Device-Id': deviceId() },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    credentials: 'include',
  })
  if (!r.ok) {
    let code = 'failed'
    try {
      const detail = ((await r.json()) as { detail?: unknown }).detail
      if (typeof detail === 'string') code = detail
    } catch {
      /* not JSON */
    }
    throw new AuthApiError(code, r.status)
  }
  return r.status === 204 ? (undefined as T) : ((await r.json()) as T)
}

let config: AuthConfig | null = null

/** Whether Google sign-in is set up (kept once known). When the API cannot be reached the answer is "no" for now, and the demo
 *  login shows; that answer is not kept, so the next look asks again. */
export async function authConfig(): Promise<AuthAvailability> {
  if (config) return config
  try {
    return (config = await call<AuthConfig>('/auth/config'))
  } catch {
    return { google_client_id: null, password_login: false, email_confirmation: false, offline: true }
  }
}

export const fetchNonce = async () => (await call<{ nonce: string }>('/auth/nonce')).nonce
export const signInWithGoogle = (credential: string, claimGuest = false) => call<SignIn>('/auth/google', { method: 'POST', body: { credential, claim_guest: claimGuest } })
export const registerWithEmail = (email: string, password: string, name = '', lang: Lang = 'en', claimGuest = false) => call<SignIn>('/auth/register', { method: 'POST', body: { email, password, name, lang, claim_guest: claimGuest } })
export const loginWithEmail = (email: string, password: string) => call<SignIn>('/auth/login', { method: 'POST', body: { email, password } })
export const signOut = () => call<void>('/auth/logout', { method: 'POST' })

// confirming an address and choosing a new password (the links in the emails open /verify and /reset, see EmailLinkPage.tsx)
export const verifyEmail = (token: string) => call<{ ok: true }>('/auth/verify', { method: 'POST', body: { token } })
export const resendConfirmation = (lang: Lang, email = '', password = '') => call<{ ok: true; already?: true }>('/auth/resend', { method: 'POST', body: { email, password, lang } })
export const changeEmail = (email: string, lang: Lang) => call<{ user: User }>('/auth/change-email', { method: 'POST', body: { email, lang } })
export const forgotPassword = (email: string, lang: Lang) => call<{ ok: true }>('/auth/forgot', { method: 'POST', body: { email, lang } })
export const checkResetLink = async (token: string) => (await call<{ valid: boolean }>('/auth/reset/check', { method: 'POST', body: { token } })).valid
export const resetPassword = (token: string, password: string) => call<{ ok: true }>('/auth/reset', { method: 'POST', body: { token, password } })

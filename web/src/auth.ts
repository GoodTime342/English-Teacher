// Talking to the API about who is signed in. Signing in with Google works like this: the page asks for a one-time nonce, gives
// it to Google's button, gets back a signed credential for that nonce, and sends the credential here; the API checks it and starts
// a session, kept in an HttpOnly cookie the page cannot read (so it is not in this file). See api/app/services/auth.py.
import { BASE, deviceId } from './backend'
import { AuthApiError } from './authProblems'
import type { User } from './types'

export { AuthApiError, signInProblem } from './authProblems'

export type AuthConfig = { google_client_id: string | null; password_login: boolean } // password_login: accounts with an email and password are on
export type SignIn = { user: User; how: 'login' | 'claimed' | 'created' }

async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const r = await fetch(BASE + path, {
    method: init.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', 'X-Device-Id': deviceId() },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    credentials: 'same-origin',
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
export async function authConfig(): Promise<AuthConfig> {
  if (config) return config
  try {
    return (config = await call<AuthConfig>('/auth/config'))
  } catch {
    return { google_client_id: null, password_login: false }
  }
}

export const fetchNonce = async () => (await call<{ nonce: string }>('/auth/nonce')).nonce
export const signInWithGoogle = (credential: string) => call<SignIn>('/auth/google', { method: 'POST', body: { credential } })
export const registerWithEmail = (email: string, password: string, name = '') => call<SignIn>('/auth/register', { method: 'POST', body: { email, password, name } })
export const loginWithEmail = (email: string, password: string) => call<SignIn>('/auth/login', { method: 'POST', body: { email, password } })
export const signOut = () => call<void>('/auth/logout', { method: 'POST' })

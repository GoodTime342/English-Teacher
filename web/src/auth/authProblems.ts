// What went wrong in a sign-in, in a form the page can show. Pure, so it is tested on its own (authProblems.test.ts).

/** An auth call that failed, with the reason code the API gives (invalid_nonce, email_not_verified...). */
export class AuthApiError extends Error {
  code: string
  status: number
  constructor(code: string, status: number) {
    super(`${status} ${code}`)
    this.code = code
    this.status = status
  }
}

export type SignInProblem = 'login.googleRetry' | 'login.googleUnverified' | 'login.googleDown' | 'login.googleRate' | 'login.googleFailed' | 'login.errCreds' | 'login.errTaken' | 'login.errWeak' | 'login.errEmail' | 'login.errSignedIn' | 'login.errUnconfirmed' | 'em.errLink' | 'em.errOff' | 'login.errDisabled'

/** What to tell the learner for a failed sign-in (a key of the translations). */
export function signInProblem(err: unknown): SignInProblem {
  const code = err instanceof AuthApiError ? err.code : ''
  if (code === 'invalid_nonce') return 'login.googleRetry'
  if (code === 'email_not_verified') return 'login.googleUnverified'
  if (code === 'google_unavailable' || code === 'google_off') return 'login.googleDown'
  if (code === 'rate_limited') return 'login.googleRate'
  if (code === 'invalid_credentials') return 'login.errCreds'
  if (code === 'email_taken') return 'login.errTaken'
  if (code === 'weak_password') return 'login.errWeak'
  if (code === 'invalid_email') return 'login.errEmail'
  if (code === 'already_signed_in') return 'login.errSignedIn'
  if (code === 'email_unconfirmed') return 'login.errUnconfirmed'
  if (code === 'invalid_token') return 'em.errLink'
  if (code === 'email_off') return 'em.errOff'
  if (code === 'account_disabled') return 'login.errDisabled'
  return 'login.googleFailed'
}

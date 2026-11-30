import test from 'node:test'
import assert from 'node:assert/strict'
import { AuthApiError, signInProblem } from './authProblems.ts'

test('each reason the API gives has its own message', () => {
  assert.equal(signInProblem(new AuthApiError('invalid_nonce', 401)), 'login.googleRetry')
  assert.equal(signInProblem(new AuthApiError('email_not_verified', 403)), 'login.googleUnverified')
  assert.equal(signInProblem(new AuthApiError('google_unavailable', 503)), 'login.googleDown')
  assert.equal(signInProblem(new AuthApiError('google_off', 503)), 'login.googleDown')
  assert.equal(signInProblem(new AuthApiError('rate_limited', 429)), 'login.googleRate')
})

test('the email and password reasons have their own messages', () => {
  assert.equal(signInProblem(new AuthApiError('invalid_credentials', 401)), 'login.errCreds')
  assert.equal(signInProblem(new AuthApiError('email_taken', 409)), 'login.errTaken')
  assert.equal(signInProblem(new AuthApiError('weak_password', 422)), 'login.errWeak')
  assert.equal(signInProblem(new AuthApiError('invalid_email', 422)), 'login.errEmail')
  assert.equal(signInProblem(new AuthApiError('already_signed_in', 409)), 'login.errSignedIn')
})

test('anything else is a plain failure', () => {
  assert.equal(signInProblem(new AuthApiError('invalid_google_token', 401)), 'login.googleFailed')
  assert.equal(signInProblem(new Error('network down')), 'login.googleFailed')
  assert.equal(signInProblem(undefined), 'login.googleFailed')
})

test('an AuthApiError keeps its code and status', () => {
  const e = new AuthApiError('invalid_nonce', 401)
  assert.ok(e instanceof Error && e.code === 'invalid_nonce' && e.status === 401 && e.message === '401 invalid_nonce')
})

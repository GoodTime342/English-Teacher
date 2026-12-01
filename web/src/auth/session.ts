// Mock sign-in. Nothing here talks to a server: the "session" is only a remembered name and email in this
// browser, so the login screen can be shown and tested before real accounts exist. The API still identifies
// the learner by a device id (see backend.ts).

export type MockSession = { email: string; name: string; guest: boolean; account?: boolean } // account: signed in to a real account (Google or email); the API holds the session

const KEY = 'talkwise.session'

export function getSession(): MockSession | null {
  try {
    const raw = localStorage.getItem(KEY)
    const s = raw ? (JSON.parse(raw) as Partial<MockSession>) : null // `google` is what an earlier version called `account`
    return s && typeof s.email === 'string' && typeof s.name === 'string' ? { email: s.email, name: s.name, guest: !!s.guest, ...(s.account || (s as { google?: boolean }).google ? { account: true } : {}) } : null
  } catch {
    return null
  }
}

export function saveSession(s: MockSession): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    /* storage unavailable: signed in for this visit only */
  }
}

export function clearSession(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* nothing to clear */
  }
}

export const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim())

/** "minh.tran@example.com" -> "Minh Tran" */
export function nameFromEmail(email: string): string {
  return email
    .split('@')[0]
    .split(/[._-]+/)
    .filter(Boolean)
    .map((p) => p[0].toUpperCase() + p.slice(1))
    .join(' ')
}

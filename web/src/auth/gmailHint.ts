// Gmail is the commonest address, so the email boxes let a learner type only the part before the @: "lan.tran" means lan.tran@gmail.com. Pure helpers
// (tested in gmailHint.test.ts), and whether the note about it is still shown (a choice kept on this device).
import { useSyncExternalStore } from 'react'

export const GMAIL = '@gmail.com'

/** The part of an address before the @ as someone types it: letters, digits and . _ + - (no spaces, no @). */
export const isLocalPart = (raw: string): boolean => /^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$/.test(raw.trim())

/** What to send for what was typed: an address with an @ stays as it is (trimmed), a bare name gets @gmail.com, anything else is left to be refused. */
export function expandEmail(raw: string): string {
  const v = raw.trim()
  return v && !v.includes('@') && isLocalPart(v) ? v + GMAIL : v
}

/** Is a bare name typed, that is about to get @gmail.com? */
export const isBareName = (raw: string): boolean => !raw.includes('@') && isLocalPart(raw)

const KEY = 'talkwise.gmailTipHidden' // this device only
const CHANGED = 'talkwise:gmailTip'

export const gmailTipOn = (): boolean => {
  try {
    return localStorage.getItem(KEY) !== '1'
  } catch {
    return true
  }
}

/** "Got it, do not remind me": the note is not shown again on this device. */
export function hideGmailTip(): void {
  try {
    localStorage.setItem(KEY, '1')
  } catch {
    /* no storage: it stays hidden until the page is reloaded */
  }
  window.dispatchEvent(new Event(CHANGED))
}

const subscribe = (cb: () => void) => {
  window.addEventListener(CHANGED, cb)
  window.addEventListener('storage', cb)
  return () => {
    window.removeEventListener(CHANGED, cb)
    window.removeEventListener('storage', cb)
  }
}

export const useGmailTip = (): boolean => useSyncExternalStore(subscribe, gmailTipOn, () => true)

// Google's sign-in button (Google Identity Services). Only the button and the credential it hands back are Google's; the
// credential is checked by our API, not trusted here.
export type GoogleCredential = { credential: string }
type Id = {
  initialize(config: { client_id: string; nonce?: string; callback: (r: GoogleCredential) => void; ux_mode?: 'popup'; auto_select?: boolean; itp_support?: boolean }): void
  renderButton(parent: HTMLElement, options: { type?: 'standard'; theme?: 'outline' | 'filled_black'; size?: 'large'; text?: 'continue_with' | 'signin_with'; shape?: 'pill'; width?: number; locale?: string }): void
  disableAutoSelect(): void
}
declare global {
  interface Window {
    google?: { accounts: { id: Id } }
  }
}

export const GIS_URL = 'https://accounts.google.com/gsi/client'
let loading: Promise<Id> | null = null

/** Load Google's script once. Rejects when it cannot be loaded (offline, or blocked by an ad blocker). */
export function loadGoogle(timeoutMs = 10000): Promise<Id> {
  if (window.google?.accounts.id) return Promise.resolve(window.google.accounts.id)
  loading ??= new Promise<Id>((resolve, reject) => {
    const s = Object.assign(document.createElement('script'), { src: GIS_URL, async: true, defer: true })
    const timer = setTimeout(() => (loading = null, reject(new Error('timeout'))), timeoutMs)
    s.onload = () => {
      clearTimeout(timer)
      if (window.google?.accounts.id) resolve(window.google.accounts.id)
      else {
        loading = null
        reject(new Error('missing'))
      }
    }
    s.onerror = () => (clearTimeout(timer), (loading = null), s.remove(), reject(new Error('blocked')))
    document.head.appendChild(s)
  })
  return loading
}

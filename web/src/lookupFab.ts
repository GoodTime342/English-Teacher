import { useSyncExternalStore } from 'react'

const KEY = 'talkwise.lookupFab' // this device only, like the voice
const CHANGED = 'talkwise:lookupFab'

/** Is the look-up button (the magnifying glass above the chatbot) shown? On unless the learner turned it off. */
export const lookupFabOn = (): boolean => {
  try {
    return localStorage.getItem(KEY) !== '0'
  } catch {
    return true
  }
}

export function setLookupFab(on: boolean): void {
  try {
    if (on) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, '0')
  } catch {
    /* no storage: the choice lasts until the page is reloaded */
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

export const useLookupFab = (): boolean => useSyncExternalStore(subscribe, lookupFabOn, () => true)

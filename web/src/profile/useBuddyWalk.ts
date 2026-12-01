import { useCallback, useSyncExternalStore } from 'react'
import { buddyWalks, NARROW } from './mascots'
import type { Settings } from '../types'

const KEY = 'talkwise.buddyOnPhone' // this device only: the same learner may have a phone and a computer
const CHANGED = 'talkwise:buddy'

const read = () => {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}
const write = (on: boolean) => {
  try {
    if (on) localStorage.setItem(KEY, '1')
    else localStorage.removeItem(KEY)
  } catch {
    /* no storage: it stays off */
  }
  window.dispatchEvent(new Event(CHANGED))
}
const subscribe = (cb: () => void) => {
  const mq = window.matchMedia(`(max-width: ${NARROW - 1}px)`)
  mq.addEventListener('change', cb)
  window.addEventListener(CHANGED, cb)
  window.addEventListener('storage', cb)
  return () => {
    mq.removeEventListener('change', cb)
    window.removeEventListener(CHANGED, cb)
    window.removeEventListener('storage', cb)
  }
}
const narrowNow = () => window.matchMedia(`(max-width: ${NARROW - 1}px)`).matches

/** Whether the study buddy walks, and how to turn it on or off. On a phone it is off by default and the choice is kept on this device;
 *  on a wide screen it is the account setting (`mascot_on`), applied through `onSetting`. */
export function useBuddyWalk(settings: Pick<Settings, 'mascot_on'>, onSetting: (patch: Partial<Pick<Settings, 'mascot_on'>>) => void) {
  const narrow = useSyncExternalStore(subscribe, narrowNow, () => false)
  const local = useSyncExternalStore(subscribe, read, () => false)
  const on = buddyWalks(narrow, settings.mascot_on, local)
  const set = useCallback((v: boolean) => (narrow ? write(v) : onSetting({ mascot_on: v })), [narrow, onSetting])
  return { on, set, narrow }
}

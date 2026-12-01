import MascotRoamer from './MascotRoamer'
import type { MascotId } from './mascots'
import type { Settings } from '../types'
import { useBuddyWalk } from './useBuddyWalk'

/** The walking study buddy when it is on: on a wide screen by the account setting, on a phone only if turned on on this device. */
export default function Buddy({ id, settings }: { id: MascotId; settings: Pick<Settings, 'mascot_on'> }) {
  const { on } = useBuddyWalk(settings, () => undefined)
  return on ? <MascotRoamer id={id} /> : null
}

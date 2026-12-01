import { lazy } from 'react'

// The pages that are not needed to open the app are loaded as separate files, so the first load is smaller.
// Once the app is open and the browser is idle, they are fetched in the background (prefetchScreens), so a click on one
// finds it already here and does not wait.
const load = {
  admin: () => import('../admin/Admin'),
  billing: () => import('../billing/Billing'),
  arena: () => import('../arena/Arena'),
  news: () => import('../news/News'),
  pron: () => import('../pronunciation/Pronunciation'),
  shadow: () => import('../pronunciation/Shadowing'),
  vtest: () => import('../vocab/VocabSizeTest'),
  path: () => import('../progress/LearningPath'),
}

export const Admin = lazy(load.admin)
export const Billing = lazy(load.billing)
export const ArenaPage = lazy(() => load.arena().then((m) => ({ default: m.default })))
export const Board = lazy(() => load.arena().then((m) => ({ default: m.Board })))
export const Friends = lazy(() => load.arena().then((m) => ({ default: m.Friends })))
export const News = lazy(load.news)
export const Pronunciation = lazy(load.pron)
export const Shadowing = lazy(load.shadow)
export const VocabSizeTest = lazy(load.vtest)
export const LearningPath = lazy(load.path)

/** Fetch the other pages one after another while the browser has nothing else to do. The admin page only for admins. */
export function prefetchScreens(admin: boolean) {
  const queue = Object.entries(load).filter(([k]) => admin || k !== 'admin').map(([, f]) => f)
  const idle = (cb: () => void) => ('requestIdleCallback' in window ? window.requestIdleCallback(cb, { timeout: 4000 }) : setTimeout(cb, 1500))
  const next = () => {
    const f = queue.shift()
    if (f) f().catch(() => undefined).finally(() => idle(next))
  }
  idle(next)
}

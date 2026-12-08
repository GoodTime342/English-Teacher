// Pages that were opened before (or fetched in the background while the learner was elsewhere) show their data at once, with no waiting.
//
// withReadCache wraps a Backend. A read (dashboard, vocabulary, scenarios ...) is kept for FRESH_MS: asked again within that time it
// answers from memory, with no request. After that the old answer is still handed over at once (`promise.cached`, which useLoad shows) while
// a new one is fetched quietly and replaces it. Anything that changes something on the server (a review, a setting, a finished chat ...)
// makes every kept answer stale, and the ones the learner has really looked at are fetched again a moment later, so the next page is
// right when it opens. A failed request is never kept. Pure, so it is tested on its own (readCache.test.ts).
import type { Backend } from '../backend'

export const FRESH_MS = 30_000
const REFRESH_AFTER_CHANGE_MS = 1_500 // a burst of changes (reviewing five words) refreshes once

/** Reads that are kept. Their answer depends on their arguments (board(by), news(q)), so the arguments are part of the key. */
const KEPT = new Set(['dashboard', 'scenarios', 'teachers', 'vocab', 'vocabSchedule', 'vocabProgress', 'learningPath', 'vocabTestInfo', 'packs', 'progress', 'achievements', 'arena', 'board', 'newsTopics', 'news', 'pronSounds', 'pronWords', 'pronProgress'])
/** Calls that neither change anything that is kept nor should be kept: polls, lookups, one-off reads. They leave the cache alone. */
const NEUTRAL = new Set(['me', 'llmStatus', 'findPicturesStatus', 'arenaInbox', 'assistantChats', 'assistantChat', 'pronIpa', 'searchDictionary', 'suggestWord', 'dictionaryPictures', 'pictureCandidates', 'tutorToken', 'newsArticle', 'newsLiked', 'vocabPictures', 'pack', 'packWords', 'placementQuestions', 'duel', 'learnQueue', 'activeSession', 'saveDraft', 'pastSessions', 'sessionDetail'])

type Fn = (...args: unknown[]) => Promise<unknown>
type Entry = { call: Fn; has: boolean; data?: unknown; at: number; stale: boolean; inflight?: Promise<unknown>; seen: boolean }
export type Cached<T> = Promise<T> & { hasCached?: boolean; cached?: T }

let warming = false

/** Run `fn` as background warming: what it fetches is kept but is not yet something the learner has looked at. */
export function warm(fn: () => void): void {
  warming = true
  try {
    fn()
  } finally {
    warming = false
  }
}

export function withReadCache(b: Backend, now: () => number = Date.now): Backend {
  const entries = new Map<string, Entry>()
  const wrapped: Record<string, unknown> = { ...b }
  let timer: ReturnType<typeof setTimeout> | undefined

  const fetchInto = (e: Entry): Promise<unknown> => {
    if (e.inflight) return e.inflight // two pages asking at once make one request
    const p = e.call().then(
      (d) => ((e.data = d), (e.has = true), (e.at = now()), (e.stale = false), (e.inflight = undefined), d),
      (err) => ((e.inflight = undefined), Promise.reject(err)),
    )
    e.inflight = p
    return p
  }

  const changed = () => {
    for (const e of entries.values()) e.stale = true
    clearTimeout(timer)
    timer = setTimeout(() => {
      for (const e of entries.values()) if (e.seen && e.stale) fetchInto(e).catch(() => undefined)
    }, REFRESH_AFTER_CHANGE_MS)
  }

  for (const [name, member] of Object.entries(b)) {
    if (typeof member !== 'function') continue
    const fn = (...args: unknown[]) => (member as Fn).apply(b, args)
    if (KEPT.has(name)) {
      wrapped[name] = (...args: unknown[]) => {
        const key = name + JSON.stringify(args)
        let e = entries.get(key)
        if (!e) entries.set(key, (e = { call: () => fn(...args), has: false, at: 0, stale: true, seen: false }))
        if (!warming) e.seen = true
        const fresh = e.has && !e.stale && now() - e.at < FRESH_MS
        const out: Cached<unknown> = fresh ? Promise.resolve(e.data) : fetchInto(e)
        if (e.has) {
          out.hasCached = true // the page shows this at once while the new answer is on its way
          out.cached = e.data
        }
        return out
      }
    } else if (!NEUTRAL.has(name)) {
      wrapped[name] = async (...args: unknown[]) => {
        try {
          return await fn(...args)
        } finally {
          changed() // even a call that failed may have changed something before it failed
        }
      }
    }
  }
  return wrapped as unknown as Backend
}

/** The pages' data, fetched one after another in the background once the app is open, so that going to a tab finds it already here. */
export function warmData(b: Backend): void {
  const reads: (() => Promise<unknown>)[] = [
    () => b.dashboard(), () => b.vocab(), () => b.scenarios(), () => b.progress(), () => b.vocabProgress(), () => b.vocabSchedule(), () => b.learningPath(),
    () => b.packs(), () => b.achievements(), () => b.arena(), () => b.board('week'), () => b.pronProgress(), () => b.pronSounds(), () => b.pronWords(),
    () => b.newsTopics(), () => b.teachers(), () => b.vocabTestInfo(),
  ]
  const idle = (cb: () => void) => ('requestIdleCallback' in window ? window.requestIdleCallback(cb, { timeout: 3000 }) : setTimeout(cb, 800))
  const next = () => {
    const read = reads.shift()
    if (!read) return
    warm(() => void read().catch(() => undefined))
    idle(next)
  }
  idle(next)
}

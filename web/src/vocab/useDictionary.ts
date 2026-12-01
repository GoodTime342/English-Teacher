import { useCallback, useEffect, useRef, useState } from 'react'
import type { Backend } from '../backend'
import { normalizeQuery } from './dictionary'
import type { DictionaryWord } from '../types'

type Options = { limit: number; minChars?: number; debounceMs?: number; byWord?: boolean }
type State = { items: DictionaryWord[]; total: number; matched: 'word' | 'meaning'; loading: boolean; failed: boolean }
const EMPTY: State = { items: [], total: 0, matched: 'word', loading: false, failed: false }

/** Search the app dictionary as the learner types: waits a moment after the last key, ignores answers that arrive late,
 *  and can load the next page of the same search. `refresh` asks again (after a word was added, to update "in my list"). */
export function useDictionarySearch(backend: Backend, query: string, { limit, minChars = 1, debounceMs = 200, byWord = false }: Options) {
  const q = normalizeQuery(query)
  const [state, setState] = useState<State>(EMPTY)
  const [again, setAgain] = useState(0)
  const latest = useRef(q) // the search the page is waiting for: older answers are dropped
  latest.current = q

  useEffect(() => {
    if (q.length < minChars) {
      setState(EMPTY)
      return
    }
    setState((s) => ({ ...s, loading: true }))
    const timer = setTimeout(() => {
      backend.searchDictionary(q, limit, 0, byWord).then(
        (page) => latest.current === q && setState({ items: page.items, total: page.total, matched: page.matched ?? 'word', loading: false, failed: false }),
        () => latest.current === q && setState({ ...EMPTY, failed: true }),
      )
    }, debounceMs)
    return () => clearTimeout(timer)
  }, [backend, q, limit, minChars, debounceMs, again, byWord])

  const more = useCallback(async () => {
    const page = await backend.searchDictionary(q, limit, byWord ? new Set(state.items.map((w) => w.word)).size : state.items.length, byWord)
    if (latest.current !== q) return
    setState((s) => ({ ...s, items: [...s.items, ...page.items.filter((n) => !s.items.some((o) => o.id === n.id))], total: page.total }))
  }, [backend, q, limit, state.items, byWord])

  const refresh = useCallback(() => setAgain((n) => n + 1), [])
  /** Mark one word as now in the learner's list without asking again. */
  const markAdded = useCallback((id: number) => setState((s) => ({ ...s, items: s.items.map((w) => (w.id === id ? { ...w, in_my_list: true } : w)) })), [])

  /** Show what the learner chose when they added (or edited) a word: in the list, with their meanings and wording. */
  const patch = useCallback((id: number, change: Partial<DictionaryWord>) => setState((s) => ({ ...s, items: s.items.map((w) => (w.id === id ? { ...w, ...change } : w)) })), [])

  return { ...state, patch, query: q, loaded: byWord ? new Set(state.items.map((w) => w.word)).size : state.items.length, canLoadMore: (byWord ? new Set(state.items.map((w) => w.word)).size : state.items.length) < state.total, more, refresh, markAdded }
}

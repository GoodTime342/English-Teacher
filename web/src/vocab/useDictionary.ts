import { useCallback, useEffect, useState } from 'react'
import { useLatest } from '../ui/hooks'
import type { Backend } from '../backend'
import { normalizeQuery } from './dictionary'
import type { DictionaryWord } from '../types'

type Options = { limit: number; minChars?: number; debounceMs?: number; byWord?: boolean }
type State = { items: DictionaryWord[]; total: number; matched: 'word' | 'meaning'; loading: boolean; failed: boolean }
const EMPTY: State = { items: [], total: 0, matched: 'word', loading: false, failed: false }
type Answer = State & { key: string } // what the last answer was for: a search is loading until its own answer is in

/** Search the app dictionary as the learner types: waits a moment after the last key, ignores answers that arrive late,
 *  and can load the next page of the same search. `refresh` asks again (after a word was added, to update "in my list"). */
export function useDictionarySearch(backend: Backend, query: string, { limit, minChars = 1, debounceMs = 200, byWord = false }: Options) {
  const q = normalizeQuery(query)
  const [answer, setState] = useState<Answer>({ ...EMPTY, key: '' })
  const [again, setAgain] = useState(0)
  const latest = useLatest(q) // the search the page is waiting for: older answers are dropped
  const short = q.length < minChars
  const key = `${q}|${limit}|${byWord}|${again}`
  // Too short: nothing. Otherwise the last answer, still shown (and marked loading) while the one for a new search is on its way.
  const state: State = short ? EMPTY : { ...answer, loading: answer.key !== key }

  useEffect(() => {
    if (short) return
    const timer = setTimeout(() => {
      backend.searchDictionary(q, limit, 0, byWord).then(
        (page) => latest.current === q && setState({ items: page.items, total: page.total, matched: page.matched ?? 'word', loading: false, failed: false, key }),
        () => latest.current === q && setState({ ...EMPTY, failed: true, key }),
      )
    }, debounceMs)
    return () => clearTimeout(timer)
  }, [backend, q, limit, short, debounceMs, byWord, latest, key])

  const more = useCallback(async () => {
    const page = await backend.searchDictionary(q, limit, byWord ? new Set(state.items.map((w) => w.word)).size : state.items.length, byWord)
    if (latest.current !== q) return
    setState((s) => ({ ...s, items: [...s.items, ...page.items.filter((n) => !s.items.some((o) => o.id === n.id))], total: page.total }))
  }, [backend, q, limit, state.items, byWord, latest])

  const refresh = useCallback(() => setAgain((n) => n + 1), [])
  /** Mark one word as now in the learner's list without asking again. */
  const markAdded = useCallback((id: number) => setState((s) => ({ ...s, items: s.items.map((w) => (w.id === id ? { ...w, in_my_list: true } : w)) })), [])

  /** Show what the learner chose when they added (or edited) a word: in the list, with their meanings and wording. */
  const patch = useCallback((id: number, change: Partial<DictionaryWord>) => setState((s) => ({ ...s, items: s.items.map((w) => (w.id === id ? { ...w, ...change } : w)) })), [])

  return { ...state, patch, query: q, loaded: byWord ? new Set(state.items.map((w) => w.word)).size : state.items.length, canLoadMore: (byWord ? new Set(state.items.map((w) => w.word)).size : state.items.length) < state.total, more, refresh, markAdded }
}

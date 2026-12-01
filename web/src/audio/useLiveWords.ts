import { useEffect, useState } from 'react'
import { matchedCount, splitWords } from './karaoke'

type Recognition = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: (() => void) | null
  start(): void
  abort(): void
}
type Ctor = new () => Recognition

/** Whether this browser can follow speech as it is said (Chrome and Edge can; Firefox cannot). */
export const liveSupported = (): boolean => typeof window !== 'undefined' && !!((window as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: Ctor }).webkitSpeechRecognition)

/** While `active`, how many words of `target` the learner has said so far, from the browser's speech recognition as they speak. It only
 *  drives the green words (the score is the AI's, from the recording): where recognition is not available, or fails, it stays at 0. */
export function useLiveWords(target: string, active: boolean): number {
  const [heard, setHeard] = useState<{ target: string; n: number } | null>(null) // null between runs: a new run starts from 0
  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor }
    const Rec = w.SpeechRecognition ?? w.webkitSpeechRecognition
    if (!active || !Rec) return
    const words = splitWords(target).map((x) => x.text)
    let rec: Recognition | null = null
    try {
      rec = new Rec()
      rec.lang = 'en-US'
      rec.continuous = true
      rec.interimResults = true
      rec.onresult = (e) => {
        const said = Array.from(e.results).map((r) => r[0]?.transcript ?? '').join(' ')
        setHeard({ target, n: matchedCount(words, said.split(/\s+/)) })
      }
      rec.onerror = () => undefined // no permission, no network: the words simply stay as they are
      rec.start()
    } catch {
      rec = null
    }
    return () => {
      try { rec?.abort() } catch { /* already stopped */ }
      setHeard(null)
    }
  }, [target, active])
  return active && heard?.target === target ? heard.n : 0
}

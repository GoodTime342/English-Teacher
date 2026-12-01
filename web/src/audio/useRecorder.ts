import { useCallback, useEffect, useRef, useState } from 'react'

export type RecorderState = 'idle' | 'recording' | 'done'
export type RecorderProblem = 'denied' | 'nomic' | 'unsupported' | 'failed' | null

export const MAX_SECONDS = 12 // a recording stops by itself after this

/** Record from the microphone: start, stop (or it stops itself at MAX_SECONDS), then `blob` holds what was recorded. */
export function useRecorder() {
  const [state, setState] = useState<RecorderState>('idle')
  const [blob, setBlob] = useState<Blob | null>(null)
  const [seconds, setSeconds] = useState(0)
  const [problem, setProblem] = useState<RecorderProblem>(null)
  const rec = useRef<MediaRecorder | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const timer = useRef<number | undefined>(undefined)

  const release = () => {
    window.clearInterval(timer.current)
    stream.current?.getTracks().forEach((t) => t.stop())
    stream.current = null
  }
  useEffect(() => release, [])

  const start = useCallback(async () => {
    setProblem(null)
    setBlob(null)
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return setProblem('unsupported')
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
    } catch (e) {
      const name = (e as DOMException).name
      return setProblem(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'nomic' : 'failed')
    }
    const chunks: Blob[] = []
    const r = new MediaRecorder(stream.current)
    rec.current = r
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    r.onstop = () => {
      release()
      setBlob(chunks.length ? new Blob(chunks, { type: r.mimeType || 'audio/webm' }) : null)
      setState(chunks.length ? 'done' : 'idle')
      if (!chunks.length) setProblem('failed')
    }
    r.start()
    setSeconds(0)
    setState('recording')
    const began = Date.now()
    timer.current = window.setInterval(() => {
      const s = (Date.now() - began) / 1000
      setSeconds(s)
      if (s >= MAX_SECONDS && r.state === 'recording') r.stop()
    }, 100)
  }, [])

  const stop = useCallback(() => {
    if (rec.current?.state === 'recording') rec.current.stop()
  }, [])
  const reset = useCallback(() => {
    setBlob(null)
    setState('idle')
    setSeconds(0)
    setProblem(null)
  }, [])

  return { state, blob, seconds, problem, start, stop, reset }
}

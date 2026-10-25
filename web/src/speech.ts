// Text to speech through the browser's built-in voices. Everything the app reads aloud goes through speak(), so the
// learner's speaking pace and voice choice apply everywhere. The practice material is English whatever the interface language.
import { useEffect, useState } from 'react'

export type Pace = 'Slow' | 'Normal' | 'Fast'
export const PACES: Pace[] = ['Slow', 'Normal', 'Fast']
export const PACE_RATE: Record<Pace, number> = { Slow: 0.75, Normal: 1, Fast: 1.25 }
export const SAMPLE = "Hello! I'm Emma. Let's practise English together."

const VOICE_KEY = 'talkwise.voice'
let pace: Pace = 'Normal'
let memoryPref: string | null = null // used only when localStorage is unavailable

/** Set from the learner's saved settings (also pass any unknown value: it falls back to Normal). */
export function setPace(p: string): void {
  pace = (PACES as string[]).includes(p) ? (p as Pace) : 'Normal'
}

export const supported = () => typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined'

// The chosen voice is remembered on this device only: voices differ from one device to the next.
export function getVoicePref(): string | null {
  try {
    return localStorage.getItem(VOICE_KEY)
  } catch {
    return null
  }
}

export function setVoicePref(voiceURI: string | null): void {
  try {
    if (voiceURI) localStorage.setItem(VOICE_KEY, voiceURI)
    else localStorage.removeItem(VOICE_KEY)
  } catch {
    /* storage unavailable: the choice lasts for this visit only */
    memoryPref = voiceURI
  }
}

const savedVoiceURI = () => getVoicePref() ?? memoryPref

export function englishVoices(): SpeechSynthesisVoice[] {
  if (!supported()) return []
  return speechSynthesis
    .getVoices()
    .filter((v) => v.lang.toLowerCase().startsWith('en'))
    .sort((a, b) => a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name))
}

/** The voice to use: the saved one if this device still has it, otherwise undefined (the browser's English default). */
export function chosenVoice(): SpeechSynthesisVoice | undefined {
  const uri = savedVoiceURI()
  return uri ? englishVoices().find((v) => v.voiceURI === uri) : undefined
}

/** Voices load asynchronously in most browsers, so this updates when they arrive. */
export function useEnglishVoices(): SpeechSynthesisVoice[] {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(englishVoices)
  useEffect(() => {
    if (!supported()) return
    const update = () => setVoices(englishVoices())
    speechSynthesis.addEventListener('voiceschanged', update)
    update()
    return () => speechSynthesis.removeEventListener('voiceschanged', update)
  }, [])
  return voices
}

type Callbacks = { onstart?: () => void; onend?: () => void }

/** Read English text aloud at the learner's pace, in their chosen voice. Replaces anything still being spoken. */
export function speak(text: string, cb: Callbacks = {}): void {
  if (!supported()) {
    setTimeout(() => cb.onend?.(), 0) // no speech on this device: let the caller carry on
    return
  }
  speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  const voice = chosenVoice()
  if (voice) {
    u.voice = voice
    u.lang = voice.lang
  } else {
    u.lang = 'en-US'
  }
  u.rate = PACE_RATE[pace]
  if (cb.onstart) u.onstart = cb.onstart
  u.onend = () => cb.onend?.()
  u.onerror = () => cb.onend?.() // a cancelled or failed utterance must not leave the caller waiting
  speechSynthesis.speak(u)
}

export function stopSpeaking(): void {
  if (supported()) speechSynthesis.cancel()
}

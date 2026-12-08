import { buddyName } from '../buddyState.ts'
// Text to speech through the browser's built-in voices. Everything the app reads aloud goes through speak(), so the
// learner's speaking pace and voice choice apply everywhere. The practice material is English whatever the interface language.
import { useEffect, useState, useSyncExternalStore } from 'react'

export type Pace = 'Slow' | 'Normal' | 'Fast'
export type Accent = 'uk' | 'us'
export const PACES: Pace[] = ['Slow', 'Normal', 'Fast']
export const PACE_RATE: Record<Pace, number> = { Slow: 0.75, Normal: 1, Fast: 1.25 }
export const sample = () => `Hello! I'm ${buddyName()}. Let's practise English together.`

const VOICE_KEY = 'talkwise.voiceSlot'
let pace: Pace = 'Normal'
let memoryPref: VoiceSlot | null = null // used only when localStorage is unavailable

/** Set from the learner's saved settings (also pass any unknown value: it falls back to Normal). */
export function setPace(p: string): void {
  pace = (PACES as string[]).includes(p) ? (p as Pace) : 'Normal'
}

export const supported = () => typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined'

// The voice is one of four: a woman or a man, British or American. The choice is remembered on this device only: the voices
// a device has differ from one device to the next, and the browser does not say which are men or women (voiceGender guesses).
export type Gender = 'female' | 'male'
export type VoiceSlot = { gender: Gender; accent: Accent }
export const GENDERS: Gender[] = ['female', 'male']
export const ACCENTS: Accent[] = ['us', 'uk']
export const VOICE_SLOTS: VoiceSlot[] = GENDERS.flatMap((gender) => ACCENTS.map((accent) => ({ gender, accent })))
export const DEFAULT_SLOT: VoiceSlot = { gender: 'female', accent: 'us' } // Emma, the teacher
export const slotKey = (s: VoiceSlot) => `${s.gender}-${s.accent}`

export function parseSlot(value: string | null | undefined): VoiceSlot | null {
  return VOICE_SLOTS.find((s) => slotKey(s) === value) ?? null
}

export function getVoicePref(): VoiceSlot | null {
  try {
    return parseSlot(localStorage.getItem(VOICE_KEY)) ?? memoryPref
  } catch {
    return memoryPref
  }
}

export function setVoicePref(slot: VoiceSlot): void {
  memoryPref = slot
  try {
    localStorage.setItem(VOICE_KEY, slotKey(slot))
  } catch {
    /* storage unavailable: the choice lasts for this visit only */
  }
}

export function englishVoices(): SpeechSynthesisVoice[] {
  if (!supported()) return []
  return speechSynthesis
    .getVoices()
    .filter((v) => v.lang.toLowerCase().startsWith('en'))
    .sort((a, b) => a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name))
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

/** The part of a voice the choice looks at (a SpeechSynthesisVoice has all of it). */
export type VoiceInfo = { lang: string; name: string; voiceURI: string; localService: boolean; default: boolean }
const ACCENT_LANG: Record<Accent, string> = { uk: 'en-GB', us: 'en-US' }

/** Does a voice's language tag mean this accent? Android writes "en_GB", and some systems say "en-UK". */
export function matchesAccent(lang: string, accent: Accent): boolean {
  const l = lang.toLowerCase().replace('_', '-')
  return accent === 'uk' ? l === 'en-gb' || l === 'en-uk' : l === 'en-us'
}

/** The best voice for an accent: the learner's own choice when it is of that accent, else one built into the device (it
 *  works offline and starts at once), else the device's default, else the first. Undefined when there is none. */
export function pickVoice<T extends VoiceInfo>(voices: readonly T[], accent: Accent, preferredURI?: string | null): T | undefined {
  const of = voices.filter((v) => matchesAccent(v.lang, accent))
  return of.find((v) => v.voiceURI === preferredURI) ?? of.find((v) => v.localService && v.default) ?? of.find((v) => v.localService) ?? of.find((v) => v.default) ?? of[0]
}

// Names of voices that are known to be a woman's or a man's (browsers give a name and a language, not a gender).
const FEMALE = new Set(['samantha', 'karen', 'serena', 'kate', 'moira', 'fiona', 'tessa', 'victoria', 'allison', 'ava', 'susan', 'zira', 'hazel', 'libby', 'sonia', 'maisie', 'jenny', 'aria', 'michelle', 'ana', 'emma', 'amy', 'joanna', 'salli', 'kimberly', 'ivy', 'kendra', 'nicole', 'olivia', 'siri', 'catherine', 'veena', 'heather', 'emily', 'jessa', 'sara', 'nora', 'holly', 'lucy', 'stephanie', 'eva', 'linda', 'bella', 'princess', 'flo', 'sandy', 'shelley', 'grandma'])
const MALE = new Set(['daniel', 'arthur', 'oliver', 'thomas', 'george', 'alex', 'fred', 'aaron', 'ralph', 'bruce', 'junior', 'albert', 'gordon', 'lee', 'reed', 'rocko', 'eddy', 'grandpa', 'evan', 'nathan', 'mark', 'david', 'james', 'guy', 'ryan', 'brian', 'christopher', 'eric', 'roger', 'steffan', 'andrew', 'liam', 'matthew', 'joey', 'justin', 'kevin', 'russell', 'geraint', 'rishi', 'tom', 'jorge'])

/** Is a voice a woman's or a man's? From its name: "Female" or "Male" in it, a well known first name ("Samantha", "Daniel",
 *  "Microsoft Zira Desktop"), or Google's own (the plain "Google US English" is a woman's). Null when it cannot tell. */
export function voiceGender(v: Pick<VoiceInfo, 'name'>): Gender | null {
  const name = v.name.toLowerCase()
  if (/\bfemale\b|\bwoman\b/.test(name)) return 'female'
  if (/\bmale\b|\bman\b/.test(name)) return 'male'
  if (/^google (us|uk) english$/.test(name)) return 'female'
  for (const word of name.split(/[^a-z]+/)) {
    if (FEMALE.has(word)) return 'female'
    if (MALE.has(word)) return 'male'
  }
  return null
}

const best = <T extends VoiceInfo>(of: readonly T[]): T | undefined => of.find((v) => v.localService && v.default) ?? of.find((v) => v.localService) ?? of.find((v) => v.default) ?? of[0]

/** The voice for one of the four choices: of that accent and that gender, built into the device when there is one (it works
 *  offline and starts at once). Undefined when the device has none. */
export function voiceForSlot<T extends VoiceInfo>(voices: readonly T[], slot: VoiceSlot): T | undefined {
  return best(voices.filter((v) => matchesAccent(v.lang, slot.accent) && voiceGender(v) === slot.gender))
}

/** Which of the four choices this device can speak. */
export function availableSlots(voices: readonly VoiceInfo[]): Record<string, boolean> {
  return Object.fromEntries(VOICE_SLOTS.map((s) => [slotKey(s), voiceForSlot(voices, s) !== undefined]))
}

/** The voice to speak with when no accent is asked for: the chosen one; when the device lacks it, the nearest (the same gender in
 *  the other accent, then the other gender in the same accent), and last the browser's own English voice (undefined). */
export function voiceForChoice<T extends VoiceInfo>(voices: readonly T[], slot: VoiceSlot | null): T | undefined {
  const want = slot ?? DEFAULT_SLOT
  const other = (a: Accent): Accent => (a === 'uk' ? 'us' : 'uk')
  const swap = (g: Gender): Gender => (g === 'female' ? 'male' : 'female')
  return voiceForSlot(voices, want) ?? voiceForSlot(voices, { gender: want.gender, accent: other(want.accent) }) ?? voiceForSlot(voices, { gender: swap(want.gender), accent: want.accent }) ?? voiceForSlot(voices, { gender: swap(want.gender), accent: other(want.accent) })
}

/** The voice for the UK or US button: the chosen gender in that accent; failing that any voice of the accent. */
export function voiceForAccent<T extends VoiceInfo>(voices: readonly T[], accent: Accent, slot: VoiceSlot | null): T | undefined {
  return voiceForSlot(voices, { gender: (slot ?? DEFAULT_SLOT).gender, accent }) ?? pickVoice(voices, accent)
}

/** Which accents this device can speak, as the voices arrive. */
export function useAccents(): Record<Accent, boolean> {
  const voices = useEnglishVoices()
  const h = useHostedSlots()
  const has = (a: Accent) => voices.some((v) => matchesAccent(v.lang, a)) || Object.entries(h).some(([k, on]) => on && k.endsWith(`-${a}`))
  return { uk: has('uk'), us: has('us') }
}

type Callbacks = { /** speaking speed (1 = normal); the learner's pace setting when left out */ rate?: number; onstart?: () => void; onend?: () => void; accent?: Accent; /** called with the character a word starts at, as the voice reaches it (where the voice reports it) */ onboundary?: (charIndex: number) => void }

// ---- a hosted voice: the server reads words and short phrases in the four voices (woman or man, US or UK), so they sound the same on every device ----
type HostedApi = { speechVoices(): Promise<Record<string, boolean>>; wordSpeech(text: string, gender: string, accent: string): Promise<Blob> }
const NO_SLOTS: Record<string, boolean> = {}
let hosted: { api: HostedApi; slots: Record<string, boolean> } | null = null
let hostedFails = 0
const hostedListeners = new Set<() => void>()
const hostedChanged = () => hostedListeners.forEach((f) => f())
const HOSTED_MAX = 120 // longer texts (and karaoke, which needs the browser's word events) use the browser's voice
const heard = new Map<string, string>() // the audio already fetched (object URLs), so a word is asked for once
let audio: HTMLAudioElement | null = null
let turn = 0 // changes with each speak(), so a late answer for an older one is dropped

/** Ask the server which hosted voices it has; the app then reads words with them and keeps the browser's voice as the fallback. */
export function enableHostedVoice(api: HostedApi): void {
  api.speechVoices().then(
    (slots) => { hosted = Object.values(slots).some(Boolean) ? { api, slots } : null; hostedFails = 0; hostedChanged() },
    () => undefined,
  )
}
export const hostedSlots = (): Record<string, boolean> => hosted?.slots ?? NO_SLOTS
/** The hosted voices, as they arrive (for the settings and the UK/US buttons). */
export function useHostedSlots(): Record<string, boolean> {
  return useSyncExternalStore((f) => (hostedListeners.add(f), () => void hostedListeners.delete(f)), hostedSlots)
}
/** Can this device read anything aloud: with the browser's voice or the hosted one. */
export const canSpeak = (): boolean => supported() || hosted !== null

function stopAudio(): void {
  if (audio) { audio.pause(); audio = null }
}

async function speakHosted(text: string, cb: Callbacks, me: number): Promise<void> {
  const want = getVoicePref() ?? DEFAULT_SLOT
  const accent = cb.accent ?? want.accent
  const name = `${want.gender}-${accent}`
  const h = hosted
  if (!h?.slots[name]) return speakBrowser(text, cb)
  try {
    const key = `${name}|${text.trim().toLowerCase()}`
    let url = heard.get(key)
    if (!url) {
      url = URL.createObjectURL(await h.api.wordSpeech(text, want.gender, accent))
      heard.set(key, url)
      if (heard.size > 200) { const old = heard.keys().next().value as string; URL.revokeObjectURL(heard.get(old) as string); heard.delete(old) }
    }
    hostedFails = 0
    if (me !== turn) return // something newer replaced it while it was coming
    const a = new Audio(url)
    a.playbackRate = cb.rate ?? PACE_RATE[pace]
    a.onplay = () => cb.onstart?.()
    a.onended = () => cb.onend?.()
    a.onerror = () => cb.onend?.()
    audio = a
    await a.play()
  } catch {
    if (++hostedFails >= 3) { hosted = null; hostedChanged() } // it keeps failing: stay with the browser's voice
    if (me === turn) speakBrowser(text, cb)
  }
}

/** Read English text aloud at the learner's pace, in their chosen voice (or a British or American one when `accent` is
 *  given). Replaces anything still being spoken. A word or short phrase is read by the hosted voice when the server has one. */
export function speak(text: string, cb: Callbacks = {}): void {
  const me = ++turn
  stopAudio()
  if (hosted && !cb.onboundary && text.length <= HOSTED_MAX) {
    if (supported()) speechSynthesis.cancel()
    void speakHosted(text, cb, me)
    return
  }
  speakBrowser(text, cb)
}

function speakBrowser(text: string, cb: Callbacks): void {
  if (!supported()) {
    setTimeout(() => cb.onend?.(), 0) // no speech on this device: let the caller carry on
    return
  }
  speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  const voice = cb.accent ? voiceForAccent(englishVoices(), cb.accent, getVoicePref()) : voiceForChoice(englishVoices(), getVoicePref())
  if (voice) {
    u.voice = voice
    u.lang = voice.lang
  } else {
    u.lang = cb.accent ? ACCENT_LANG[cb.accent] : 'en-US'
  }
  u.rate = cb.rate ?? PACE_RATE[pace]
  if (cb.onstart) u.onstart = cb.onstart
  if (cb.onboundary) u.onboundary = (e) => { if (e.name === 'word') cb.onboundary?.(e.charIndex) }
  u.onend = () => cb.onend?.()
  u.onerror = () => cb.onend?.() // a cancelled or failed utterance must not leave the caller waiting
  speechSynthesis.speak(u)
}

/** Play audio the server made (a teacher's own voice, which also reads Vietnamese) at the learner's pace; when it cannot be had,
 *  read `fallback` aloud with speak() instead. Replaces anything still being spoken, and stopSpeaking() stops it. */
export function speakFrom(fetchAudio: () => Promise<Blob>, fallback: string, cb: Callbacks = {}): void {
  const me = ++turn
  stopAudio()
  if (supported()) speechSynthesis.cancel()
  void (async () => {
    let url = ''
    try {
      const blob = await fetchAudio()
      if (me !== turn) return // something newer replaced it while it was coming
      url = URL.createObjectURL(blob)
      const a = new Audio(url)
      a.playbackRate = cb.rate ?? PACE_RATE[pace]
      const end = () => { URL.revokeObjectURL(url); cb.onend?.() }
      a.onplay = () => cb.onstart?.()
      a.onended = end
      a.onerror = end
      audio = a
      await a.play()
    } catch {
      if (url) URL.revokeObjectURL(url)
      if (me === turn && fallback) speak(fallback, cb)
      else if (me === turn) cb.onend?.()
    }
  })()
}

export function stopSpeaking(): void {
  turn++
  stopAudio()
  if (supported()) speechSynthesis.cancel()
}

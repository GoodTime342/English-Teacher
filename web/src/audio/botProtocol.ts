// The voice bot's side of a call (VoiceAgent-Engine): what it is told when a call starts and the events it sends back. Pure, so it is
// tested (botProtocol.test.ts); voice.ts holds the Pipecat client that uses it.
import type { Scenario, Segment } from '../types'

/** A mistake the teacher noted in the learner's last line, as the voice bot sends it. */
export type BotMistake = { original: string; corrected: string; explanation: string }

/** How a call starts. `uiLang` is the learner's interface language, so the bot can give hints and explanations in it. */
export type ConnectOpts = {
  level: string
  scenario?: Scenario
  uiLang?: 'en' | 'vi'
  pace?: string
  /** 'stt' = the bot only listens and sends back what it heard (the assistant answers elsewhere) */
  mode?: 'stt'
  /** the AI teacher service session this chat already has: the bot joins it and talks in it */
  sessionId?: string
  /** the teacher, whose voice the bot speaks in */
  teacherId?: string
}

/** The handlers the bot's events go to. */
export type BotEventHandlers = {
  onSegment?(segment: Segment): void
  onMistake?(mistake: BotMistake): void
  onMicLocked?(locked: boolean): void
}

/** The voice bot's own events (onServerMessage), handed to the matching handler. */
export function serverEvent(h: BotEventHandlers, data: unknown) {
  const d = data as Record<string, unknown> | null
  if (!d || typeof d !== 'object') return
  if (d.type === 'subtitle' && typeof d.text === 'string' && (d.lang === 'vi' || d.lang === 'en')) h.onSegment?.({ lang: d.lang, text: d.text })
  else if (d.type === 'mistake' && typeof d.original === 'string' && typeof d.corrected === 'string')
    h.onMistake?.({ original: d.original, corrected: d.corrected, explanation: typeof d.explanation === 'string' ? d.explanation : '' })
  else if (d.type === 'mic_state' && typeof d.locked === 'boolean') h.onMicLocked?.(d.locked)
}

/** What the bot is told when a call starts. A chat of the AI teacher service names its session and teacher (the bot joins it and
 *  does not greet again); otherwise the legacy fields. */
export function requestBody(opts: ConnectOpts): Record<string, unknown> {
  const { level, scenario, uiLang = 'en', pace = 'Normal', mode, sessionId, teacherId } = opts
  if (mode === 'stt') return { mode, level, ui_lang: uiLang, language: uiLang === 'vi' ? 'auto' : 'en' }
  const body: Record<string, unknown> = { level, scenario: scenario?.id, ui_lang: uiLang, pace: pace.toLowerCase() }
  if (sessionId) body.session_id = sessionId
  if (teacherId) body.persona_id = teacherId
  return body
}

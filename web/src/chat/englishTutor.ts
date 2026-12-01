// Practice chats through the AI teacher service (English Tutor). The page streams each teacher turn straight from it (Server-Sent Events
// over a POST, so not EventSource) with the short-lived token our server signs; English Tutor keeps the conversation. Everything but
// streamTurn is pure, so it is tested (englishTutor.test.ts).
import type { ChatMsg, EnglishTutorConn, Fix, Segment } from '../types'

/** The events of a turn this page uses (English Tutor's /schema/events has them all). */
export type TeacherEvent =
  | { kind: 'segment'; seq: number; lang: 'vi' | 'en'; text: string }
  | { kind: 'mistake'; original: string; corrected: string; explanation_vi: string }
  | { kind: 'turn_end' }
  | { kind: 'turn_failed'; reason: string }
  | { kind: 'board' | 'terminal' }

/** A new token is asked for when less than this is left on the current one. */
const REFRESH_BEFORE_MS = 60_000

/** English Tutor refused the request: `code` is its error code (session_closed, turn_in_progress, rate_limited, ...). */
export class EnglishTutorError extends Error {
  readonly code: string
  readonly status: number
  constructor(code: string, status: number) {
    super(`${status} ${code}`)
    this.code = code
    this.status = status
  }
}

/** Split what has arrived so far into whole events; `rest` is the unfinished end, to put in front of the next chunk. */
export function parseSse(buffer: string): { events: TeacherEvent[]; rest: string } {
  const blocks = buffer.replace(/\r\n/g, '\n').split('\n\n')
  const rest = blocks.pop() ?? ''
  const events: TeacherEvent[] = []
  for (const block of blocks) {
    const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n')
    if (!data) continue
    try {
      events.push(JSON.parse(data) as TeacherEvent)
    } catch {
      // not JSON: not one of English Tutor's events, skipped
    }
  }
  return { events, rest }
}

/** All of a teacher line, as shown without its parts and as saved. */
export const textOf = (parts: Segment[]) => parts.map((p) => p.text).join(' ')

/** The English of a teacher line: what is read aloud (the Vietnamese explanations are for reading). */
export const englishOf = (parts: Segment[]) => parts.filter((p) => p.lang === 'en').map((p) => p.text).join(' ')

/** A mistake the teacher noted, as the fix box under the learner's line shows it. */
export const toFix = (e: { original: string; corrected: string; explanation_vi: string }): Fix => ({ wrong: e.original, right: e.corrected, why: e.explanation_vi })

/** Put the fix on the learner's latest line. */
export function attachFix(messages: ChatMsg[], fix: Fix): ChatMsg[] {
  const i = messages.map((m) => m.who).lastIndexOf('me')
  if (i < 0) return messages
  const next = messages.slice()
  next[i] = { ...next[i], fix }
  return next
}

/** Whether the token runs out within a minute (then the page asks our server for a new one first). */
export const needsRefresh = (conn: EnglishTutorConn, now = Date.now()) => Date.parse(conn.expires_at) - now < REFRESH_BEFORE_MS

export type TurnHandlers = { onSegment(segment: Segment): void; onMistake(fix: Fix): void }

/** The body of a turn request. `personaId`: the teacher the learner switched to, who greets them and answers this line. */
export function turnBody(text: string | null, turnId: string, personaId?: string): Record<string, string> {
  return { ...(text === null ? {} : { text }), turn_id: turnId, ...(personaId ? { persona_id: personaId } : {}) }
}

/** One teacher turn. `text` null: the teacher opens the scenario. Resolves when the turn is over, with `failed` saying why the
 *  teacher could not answer (null when it did); throws EnglishTutorError when English Tutor refused the request. */
export async function streamTurn(conn: EnglishTutorConn, sessionId: string, text: string | null, turnId: string, on: TurnHandlers, signal?: AbortSignal, personaId?: string): Promise<{ failed: string | null }> {
  const r = await fetch(`${conn.url}/sessions/${sessionId}/turns`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${conn.token}` },
    body: JSON.stringify(turnBody(text, turnId, personaId)),
    signal,
  })
  if (!r.ok || !r.body) throw new EnglishTutorError(await errorCode(r), r.status)
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return { failed: 'stream_closed' }
      const parsed = parseSse(buffer + value)
      buffer = parsed.rest
      for (const e of parsed.events) {
        if (e.kind === 'segment') on.onSegment({ lang: e.lang, text: e.text })
        else if (e.kind === 'mistake') on.onMistake(toFix(e))
        else if (e.kind === 'turn_failed') return { failed: e.reason }
        else if (e.kind === 'turn_end') return { failed: null }
      }
    }
  } finally {
    reader.cancel().catch(() => undefined) // the turn is over (or the page left): drop the rest
  }
}

async function errorCode(r: Response): Promise<string> {
  try {
    return ((await r.json()) as { error?: { code?: string } }).error?.code ?? String(r.status)
  } catch {
    return String(r.status)
  }
}

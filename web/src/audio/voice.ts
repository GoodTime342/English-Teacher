import { PipecatClient, RTVIEvent } from '@pipecat-ai/client-js'
import { DailyTransport } from '@pipecat-ai/daily-transport'
import { SmallWebRTCTransport } from '@pipecat-ai/small-webrtc-transport'
import { config } from '../config'
import { speak, stopSpeaking } from './speech'
import type { Segment } from '../types'
import { requestBody, serverEvent, type BotMistake, type ConnectOpts } from './botProtocol'

export type { BotMistake } from './botProtocol'

export type Msg = { role: 'user' | 'assistant'; content: string }
export type VoiceStatus = 'idle' | 'connecting' | 'live' | 'error'

export interface VoiceHandlers {
  onStatus(s: VoiceStatus, detail?: string): void
  /** `final` false means interim text that will be replaced */
  onUserText(text: string, final: boolean): void
  onBotText(text: string): void
  onSpeaking(who: 'user' | 'bot' | null): void
  /** Voice chats in an AI teacher service session: each piece of the teacher's line, in its language, as it is spoken (in place of onBotText) */
  onSegment?(segment: Segment): void
  onMistake?(mistake: BotMistake): void
  /** true: the learner should wait (the teacher is greeting or speaking); false: they may talk */
  onMicLocked?(locked: boolean): void
}

/** What the UI needs from a realtime voice backend. */
export interface VoiceSession {
  /** `uiLang` is the learner's interface language, so the bot can give hints and explanations in it. `sessionId`: the AI teacher service
   *  session this chat already has (the bot joins it and talks in it); `teacherId`: the teacher, whose voice the bot speaks in. */
  connect(opts: ConnectOpts): Promise<void>
  disconnect(): void
  setMuted(muted: boolean): void
  /** Push-to-talk: true when the learner starts a line, false when they are done (the bot then answers it). */
  talk(on: boolean): void
}

/** A bot URL ending in /api/offer is the SmallWebRTC offer endpoint (local bot); anything else is the runner's /start, which hands back a Daily room. */
const viaDaily = () => !!config.botUrl && !/\/api\/offer\/?$/.test(config.botUrl)

/** Real backend: the Pipecat bot, over Daily (hosted) or SmallWebRTC (local). */
export function createPipecatSession(h: VoiceHandlers): VoiceSession {
  const audio = new Audio()
  audio.autoplay = true
  const client = new PipecatClient({
    transport: viaDaily() ? new DailyTransport() : new SmallWebRTCTransport(config.iceServers ? { iceServers: config.iceServers } : undefined),
    enableMic: true,
    callbacks: {
      onTransportStateChanged: (s) => {
        if (s === 'ready') h.onStatus('live')
        else if (s === 'error') h.onStatus('error', 'Transport error')
        else if (s === 'disconnected') h.onStatus('idle')
        else h.onStatus('connecting')
      },
      onUserTranscript: (d) => h.onUserText(d.text, d.final),
      onBotTranscript: (d) => !h.onSegment && h.onBotText(d.text), // with subtitles, those carry the teacher's lines
      onServerMessage: (data) => serverEvent(h, data),
      onUserStartedSpeaking: () => h.onSpeaking('user'),
      onBotStartedSpeaking: () => h.onSpeaking('bot'),
      onUserStoppedSpeaking: () => h.onSpeaking(null),
      onBotStoppedSpeaking: () => h.onSpeaking(null),
      onError: (m) => h.onStatus('error', String(m.data ?? 'Bot error')),
    },
  })
  // Bot audio arrives as a remote track.
  client.on(RTVIEvent.TrackStarted, (track, p) => {
    if (p?.local || track.kind !== 'audio') return
    audio.srcObject = new MediaStream([track])
  })

  return {
    async connect(opts) {
      if (!config.botUrl) throw new Error('VITE_BOT_URL is not set')
      h.onStatus('connecting')
      try {
        // The fields are a contract with VoiceAgent-Engine: session_id and persona_id (a chat of the AI teacher service), else level,
        // scenario (id), ui_lang, pace. mode 'stt' = listen only. Vietnamese learners may speak either language, so let the recogniser detect it.
        const body = requestBody(opts)
        if (viaDaily()) await client.startBotAndConnect({ endpoint: config.botUrl, requestData: { transport: 'daily', createDailyRoom: true, body } } as never)
        else await client.connect({ webrtcRequestParams: { endpoint: config.botUrl, requestData: body } } as never)
      } catch (e) {
        h.onStatus('error', String(e))
      }
    },
    disconnect: () => void client.disconnect(),
    setMuted: (m) => client.enableMic(!m),
    talk(on) {
      try {
        client.sendClientMessage(on ? 'ptt_start' : 'ptt_end')
      } catch {
        // not connected (any more): nothing to tell the bot
      }
    },
  }
}

const COACH = [
  'Nice! Tip: say "I went" instead of "I go" for past events. What did you do yesterday?',
  'That sounds fun. Where do you usually go on weekends?',
  'Great answer! Tell me about your favourite food and why you like it.',
  'Good job. Can you describe your hometown in two sentences?',
]
const FALLBACK_USER = ['I go to the park yesterday', 'I like pizza very much', 'My hometown is small and quiet']

type SR = {
  lang: string
  interimResults: boolean
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
}

/** Without the bot: browser speech recognition + the teacher's replies (`getReply`, from the server; canned lines without it) + browser TTS. */
export function createMockSession(h: VoiceHandlers, getReply?: (text: string) => Promise<string>): VoiceSession {
  let turn = 0
  let live = false
  let muted = false
  let rec: SR | null = null
  const Ctor = (window as unknown as { webkitSpeechRecognition?: new () => SR }).webkitSpeechRecognition

  const say = (text: string) => {
    h.onBotText(text)
    speak(text, { onstart: () => h.onSpeaking('bot'), onend: () => (h.onSpeaking(null), listen()) })
  }

  const heard = (text: string) => {
    h.onUserText(text, true)
    if (!getReply) return void setTimeout(() => live && say(COACH[turn++ % COACH.length]), 600)
    getReply(text).then((r) => live && say(r), () => live && say(COACH[turn++ % COACH.length]))
  }

  function listen() {
    if (!live || muted) return
    if (!Ctor) return void setTimeout(() => live && heard(FALLBACK_USER[turn % 3]), 2500)
    rec = new Ctor()
    rec.lang = 'en-US'
    rec.interimResults = true
    let final = ''
    rec.onresult = (e) => {
      const r = e.results[e.results.length - 1]
      final = r[0].transcript
      if (r.isFinal) heard(final)
      else h.onUserText(final, false)
    }
    rec.onend = () => !final && live && !muted && listen()
    h.onSpeaking('user')
    rec.start()
  }

  return {
    async connect({ scenario }) {  // the mock has no listen-only mode and always plays a scenario
      h.onStatus('connecting')
      await new Promise((r) => setTimeout(r, 500))
      live = true
      h.onStatus('live')
      if (scenario) say(scenario.opener)
    },
    disconnect() {
      live = false
      rec?.stop()
      stopSpeaking()
      h.onSpeaking(null)
      h.onStatus('idle')
    },
    setMuted(m) {
      muted = m
      if (m) rec?.stop()
      else listen()
    },
    talk() {}, // the mock listens by itself
  }
}

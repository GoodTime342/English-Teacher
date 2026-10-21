# Talkwise (frontend)

An AI English teacher you speak with one-on-one. Vite, React and TypeScript, using the Nocturne design from the Talkwise Claude Design project.
This repo is **frontend only**. The realtime voice agent (STT, LLM, TTS) lives in the Pipecat repo, and the FE connects to it with `@pipecat-ai/client-js` over WebRTC.

![Dashboard](docs/home.png)

![Chat session with a live correction](docs/chat.png)

## Run

```bash
cd web
npm install
npm run dev
```

With no `VITE_BOT_URL` the app starts in **demo mode** (toggle in Settings). Demo mode uses browser speech recognition and TTS and canned teacher replies, so every screen works without a backend. To use the real bot, copy `web/env.example` to a file named `.env` in `web/`, set the URL, and turn demo mode off.

## Screens

Onboarding with a placement test, Home, Scenarios, the Chat session (voice plus live corrections), Session summary, Vocabulary review, Progress and Settings.

## Layout

- `web/src/voice.ts` has the `VoiceSession` interface with two implementations: Pipecat (real) and mock
- `web/src/data.ts` has scenarios, placement questions, vocabulary and demo grammar rules (placeholders until the real data exists)
- `web/src/Chat.tsx`, `Screens.tsx`, `Onboarding.tsx` and `App.tsx` are the UI
- `web/src/nocturne.css` is the design system

## Placeholder data

Streak, words learned, weekly minutes and history are hard-coded. They will come from the user database.

## Open contracts to agree with the backend team

- Pipecat: connect endpoint and transport (SmallWebRTC assumed), the connect request fields (`level`, `scenario`), and how transcripts, corrections and errors are sent
- Typed chat messages are demo-only until the bot accepts text input
- Corrections shown in the chat and summary come from local demo rules until the bot sends them

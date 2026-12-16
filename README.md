# Parlavo

An AI English teacher you speak with one-on-one, plus the tools around it: a personal dictionary with spaced repetition, a vocabulary-size test, a learning path, pronunciation coaching and bilingual news. The app runs in English and Vietnamese.

Vite + React frontend (`web/`), FastAPI + Postgres API (`api/`), Claude and Gemini (through OpenRouter) for the AI parts, and a separate Pipecat voice bot (another repo) for the live conversation. Every feature is described in more detail in [docs/features.md](docs/features.md).

![Home](docs/home.png)

| | |
|---|---|
| ![A practice conversation with the AI teacher, with a live correction](docs/chat.png) | ![My learning path](docs/path.png) |
| **Practice conversation.** The AI teacher plays the scenario, corrections appear under your line, target words tick off. | **Learning path.** Pick the level you want and the minutes a day; stages by rules, the plan written by AI, today's tasks. |
| ![Looking up a word](docs/lookup.png) | ![Adding a word by meaning](docs/add-meaning.png) |
| **Lookup.** One card per word, Vietnamese meanings first, tap the meaning you want to add. | **Add by meaning.** Choose the meanings, edit the definition and example, set the level, add a picture. |
| ![Vocabulary-size test result](docs/vtest-result.png) | ![The same result in Vietnamese, dark theme](docs/vtest-result-vi-dark.png) |
| **Vocabulary test.** Two steps (tick the words you know); the result is about how many words you know and your CEFR level. | The same result in Vietnamese and in the dark theme. |
| ![Vocabulary overview](docs/vocab-list.png) | ![Pronunciation coach](docs/pronunciation.png) |
| **Vocabulary.** Words due today, new words to learn, six memory levels, my words, review plan, word sets. | **Pronunciation coach.** Say a word or sentence; the AI scores each word and sound. |
| ![The chatbot assistant](docs/assistant.png) | ![Scenarios](docs/scenarios.png) |
| **Assistant.** The study buddy button (Ask Pip): questions about English, in the language you ask in, with your last five chats kept. | **Scenarios.** 20 situations from A1 to C2. |

<img src="docs/mobile-home.png" alt="Home on a phone" width="240"> <img src="docs/mobile-vtest.png" alt="The vocabulary test on a phone" width="240"> <img src="docs/home-vi.png" alt="Home in Vietnamese" width="480">

On phones (up to 860px wide) the sidebar becomes a bottom tab bar. Settings hold the speaking pace, the voice, the theme (light, dark or system), the walking study buddy and the list of data sources and credits.

## Features

- **Speaking practice.** 20 scenarios (A1 to C2, each with Vietnamese text), a 25-question placement test, live corrections, a hint button, a summary with a score, and the CEFR level moving up with practice. The AI teacher answers at your level (a scripted teacher without a key); in the app a voice bot can take over through Pipecat.
- **Personal learning path.** Level wanted + minutes a day, then stages, today's tasks and weekly progress.
- **Vocabulary.** A shared dictionary of about 88,000 entries (9,800 with CEFR levels, the rest from an open English-Vietnamese dictionary), lookup with the Vietnamese meaning first, add by meaning (pick the meanings, edit them, own part of speech, level and picture), an AI-written meaning for words the dictionary lacks, flashcards and quizzes, **six memory levels** of spaced repetition, review plan, ready-made word sets (TOEIC, Business, Everyday, A1 to C2), pictures, UK and US voices.
- **Vocabulary-size test.** The Preply-style two steps: tick known words, then a closer list around your level; the result is about N words with a range and a CEFR level, plus the words you missed to add in one tap.
- **Pronunciation coach.** Your words, the 40 sounds of English, hard basic words or your own sentence; Gemini scores the recording, and you can replay yourself with karaoke-style highlighting.
- **Bilingual news.** Fresh articles by topic, level and reading time, read in English beside the Vietnamese, with the words worth adding, and **select any word or phrase in the text to look it up or add it**; translated ahead of time by the first AI model in the list that answers.
- **Assistant (study buddy button).** Your study buddy (Pip by default) answers questions about English and knows your level, goal, streak and the words due today; the latest five chats are kept.
- **Progress.** Practice calendar, streaks, XP and badges.
- **Accounts and settings.** Guest, email and password or Google sign-in (the guest profile is kept), profile photo and frame, study buddies, dark mode, English and Vietnamese, and a **Sources** section crediting the data and its licences.

## How it fits

- Every page has an address (`/vocabulary`, `/news/42`, ...): reload stays on the page and the back button goes to the page before. The server returns `index.html` for those addresses.
- The frontend identifies a guest with an anonymous device id (`X-Device-Id`); an account (email or Google) takes over the same profile.
- A conversation starts a session (`POST /api/sessions`), talks to the Pipecat bot over WebRTC and posts the transcript on **End session**; the API analyses it (Gemini, or heuristics without a key) and updates score, level, streak and badges. The bot reads a scenario from the public `GET /api/scenarios/{id}`.
- Without the API the frontend falls back to an offline demo. Without an OpenRouter key every AI feature has a plain fallback and the green or red dot beside the version says which it is.
- Full endpoint list, progress rules and importers: [api/README.md](api/README.md).

## Run

```bash
# 1. API (see api/README.md for the database and importers)
cd api && uv sync
uv run alembic upgrade head   # creates or updates the tables (needed after pulling new migrations)
uv run python -m scripts.seed
uv run uvicorn app.main:app --reload --port 8010

# 2. Frontend (proxies /api to :8010)
cd web && npm install && npm run dev

# Tests
cd api && uv run pytest        # API
cd web && npm test             # quiz and calendar logic (Node's built-in test runner, no extra packages)
```

GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs the API tests and the web app's lint, tests and build on every pull request and every push to `main`, with the versions of the Dockerfile (Python 3.13, Node 22). A push to `main` whose tests pass is then deployed (see below).

If the API is not reachable the frontend falls back to a built-in **offline demo** (nothing is saved). With no `VITE_BOT_URL` the voice chat runs in **voice demo mode** (browser speech recognition and TTS, canned teacher replies); turn it off in Settings once the Pipecat bot is configured.

## Layout

- `web/src/backend.ts` is the typed API client plus the offline fallback; `voice.ts` is the Pipecat client (and a mock)
- `web/src/chat/Chat.tsx`, `Screens.tsx`, `Onboarding.tsx`, `App.tsx` are the UI; `organic.css` is the design system
- `api/app/` is the FastAPI app (`routers/`, `services/` for the rules, `models.py`); `api/alembic/` has migrations; `api/scripts/` has the seed and importers
- `render.yaml` and the root `Dockerfile` are ready for Render

## Versioning

The app shows its version in small type next to the logo (and at the bottom of Settings, since phones hide the logo): `v0.<n>` where **n is the number of the pull request that ships the change**. PR #4 is `v0.4`. The single source is `web/src/version.ts`; every PR sets it to its own number before it is opened, and `npm test` checks the format. If GitHub assigns a different number than expected, update the file to match.

## Deploy on Render

`render.yaml` defines one Docker service, `talkwise`. The root `Dockerfile` builds the Vite app and bakes it into the FastAPI image, so the page and `/api` share one origin (no CORS, no second service).

1. In Render choose **New → Blueprint**, pick this repo and the branch `main`, and apply `render.yaml`.
2. Set `DATABASE_URL` (the Neon connection string). `OPENROUTER_API_KEY` is optional.
3. Open the service URL. The container runs the migrations and seed on every start. Import the vocabulary once from your machine: `cd api && uv run python -m scripts.import_vocab` (it uses the `DATABASE_URL` in `api/.env`).

**How it deploys.** Work happens on a branch made from `main` and comes back through a pull request; there is no other long-lived branch. Each push to `main` runs CI, and only when the API and web jobs pass does it ask Render, through the deploy hook, to deploy that exact commit ([.github/workflows/deploy-render.yml](.github/workflows/deploy-render.yml)); each deploy is listed on the repository's Deployments page. For that, **Auto-Deploy must be off** on the Render service (it would deploy every push before its tests), and the hook's URL is the Actions secret `RENDER_DEPLOY_HOOK_URL`. *Run workflow* on that workflow redeploys by hand.

A **502** from Render means the container is not answering: check the service **Logs**. The usual causes are a missing or wrong `DATABASE_URL`, or the free instance still waking up (wait about a minute).

## Open items

- Voice bot: VoiceAgent-Engine (Pipecat on Railway, audio through Daily; speech-to-text, English Tutor and the teachers' cloned voices behind it). Set `VITE_BOT_URL` to the bot's `/start` URL at build time (a URL ending in `/api/offer` selects SmallWebRTC for a local bot instead). In a chat English Tutor holds, the mic button starts a spoken chat: the bot joins the chat's session (`session_id`) and speaks in the teacher's voice (`persona_id`; it fetches the clip from `GET /api/teachers/{id}/clip` with `VOICE_BOT_API_KEY`). The learner presses the talk button (or Space) to start a line and again to send it (push-to-talk, the bot's `VA_INPUT_MODE=ptt`); the teacher's line appears piece by piece as it is spoken, with the mistakes under the learner's line. Other chats send `level`, `scenario`, `ui_lang` and `pace`
- Scenarios made by the DailyDialog importer have no Vietnamese text yet and show in English (the importer could draft it)
- The offline demo still has only 4 placement questions and 6 scenarios
- Days follow one time zone for the whole app (`APP_TIMEZONE`, Vietnam by default), not each learner's own
- Scenarios and vocabulary beyond the seed need the importers run against the real database

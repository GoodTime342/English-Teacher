# Talkwise

An AI English teacher you speak with one-on-one. Vite + React frontend (`web/`), FastAPI + Postgres app API (`api/`), and a separate Pipecat voice bot (another repo) for the live conversation.

![Dashboard](docs/home.png)

![Chat session with a live correction](docs/chat.png)

![Session summary](docs/summary.png)

## Run

```bash
# 1. API (see api/README.md for the database and importers)
cd api && uv sync
uv run python -m scripts.seed
uv run uvicorn app.main:app --reload --port 8010

# 2. Frontend (proxies /api to :8010)
cd web && npm install && npm run dev
```

If the API is not reachable the frontend falls back to a built-in **offline demo** (nothing is saved). With no `VITE_BOT_URL` the voice chat runs in **voice demo mode** (browser speech recognition and TTS, canned teacher replies); turn it off in Settings once the Pipecat bot is configured.

## How the pieces fit

- The frontend identifies the learner with an anonymous device id (header `X-Device-Id`). Real auth comes later.
- A chat starts a session (`POST /api/sessions`), talks to the Pipecat bot over WebRTC, and on **End session** posts the transcript (`POST /api/sessions/{id}/complete`). The API analyses it (Claude, or heuristics without a key) and updates score, level, streak and the vocabulary queue.
- The Pipecat bot gets a scenario's opener, goal, targets and level from the public `GET /api/scenarios/{id}`.
- Full endpoint list, progress rules and importers are in [api/README.md](api/README.md).

## Layout

- `web/src/backend.ts` is the typed API client plus the offline fallback; `voice.ts` is the Pipecat client (and a mock)
- `web/src/Chat.tsx`, `Screens.tsx`, `Onboarding.tsx`, `App.tsx` are the UI; `nocturne.css` is the design system
- `api/app/` is the FastAPI app (`routers/`, `services/` for the rules, `models.py`); `api/alembic/` has migrations; `api/scripts/` has the seed and importers
- `render.yaml` and `api/Dockerfile` are ready for Render

## Deploy on Render

`render.yaml` defines two services: `talkwise-api` (Docker, from `api/`) and `talkwise-web` (static site, from `web/`, which proxies `/api` to the API).

1. In Render choose **New → Blueprint**, connect this GitHub repo and apply `render.yaml`.
2. When asked, set `DATABASE_URL` (the Neon connection string) on `talkwise-api`. `ANTHROPIC_API_KEY` is optional. Set `CORS_ORIGINS` to the `talkwise-web` URL.
3. If Render names the API something other than `talkwise-api.onrender.com`, update the rewrite `destination` in `render.yaml` and redeploy.
4. The API container runs the migrations and seed on every start. Import the vocabulary once from your machine: `cd api && uv run python -m scripts.import_vocab` (it uses the `DATABASE_URL` in `api/.env`).

## Open items

- Pipecat contract: connect endpoint and transport (SmallWebRTC assumed), request fields (`level`, `scenario`), and text input for typed messages
- Real auth, and timezone-aware streaks (days are UTC today)
- Scenarios and vocabulary beyond the seed need the importers run against the real database

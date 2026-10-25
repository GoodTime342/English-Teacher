# Talkwise API

FastAPI + Postgres (Neon). Identity is an anonymous device id (header `X-Device-Id`, created by the frontend); real auth comes later.

## Run

```bash
cd api
uv sync
cp env.example <dotenv file>            # name it .env and set DATABASE_URL (Neon connection string)
uv run alembic upgrade head              # create tables
uv run python -m scripts.seed            # scenarios, placement questions, a few words
uv run python -m scripts.import_vocab    # ~9,800 CEFR words with WordNet definitions
uv run uvicorn app.main:app --reload --port 8010   # http://localhost:8010/docs
uv run pytest                            # tests run on a throwaway SQLite file
```

Without `DATABASE_URL` it uses a local SQLite file, which is fine for trying things out.

## Endpoints (all under `/api`, header `X-Device-Id` required unless noted)

| Method | Path | Purpose |
| --- | --- | --- |
| GET, PATCH | `/users/me` | profile, settings (`fix_on`; `pace` = `Slow`, `Normal` or `Fast`; `daily_goal_min` 1 to 240; `ui_lang` = `English` or `Vietnamese`). Invalid values are rejected with 422 |
| GET | `/placement/questions` | questions without answers (no header needed) |
| POST | `/placement` | `{answers:[{question_id, choice}]}` sets level, enrols starter words |
| GET | `/scenarios?level=` | list; **`GET /scenarios/{id}` is public, for the Pipecat bot** |
| GET | `/dashboard` | next scenario, recommendations, streak, words learned, daily goals |
| POST | `/sessions` | start a session for a scenario |
| POST | `/sessions/{id}/complete` | `{messages:[{role,text,fix?}], seconds}` runs the analysis, updates score, level, streak, vocab |
| GET | `/sessions`, `/sessions/{id}` | history and one session with transcript and analysis |
| GET | `/vocab`, `/vocab/review` | all words with status, and the cards due now |
| POST | `/vocab/{word_id}/review` | `{grade: "again" | "good"}` |
| POST | `/vocab` | add words to review by `word_ids` or `words` |
| GET | `/progress` | CEFR bar, last 7 days of minutes, recent sessions |
| GET | `/health` (no `/api`) | database check |

## Rules (constants at the top of each file in `app/services/`)

- **Placement:** 90%+ correct is B2, 50%+ is B1, below is A2.
- **Level progress:** a finished session adds `(score - 50) // 5` points (0 to 10). 100 points moves up one level, up to C2.
- **Streak:** a UTC day counts after 60 seconds of speaking.
- **Daily goals:** speak for `daily_goal_min` (default 10), review 5 words, finish 1 scenario.
- **Vocabulary review:** simplified SM-2. "good" gives intervals of 1, 3, then `interval * ease` days. "again" resets and comes back in 10 minutes. A word is *learned* after 3 good reviews in a row.
- **Session analysis:** Claude (`ANALYSIS_MODEL`, default `claude-sonnet-5-5`) returns score, corrections, used target words and new words. Without `ANTHROPIC_API_KEY`, or if the call fails, heuristics built from the corrections the client sent are used. The response says which one ran (`analysis.source`). The explanations, headline and notes are written in the learner's `ui_lang` (English or Vietnamese); the learner's own English phrases and the word being corrected are never translated.

## Data importers

- `scripts/import_vocab.py`: CEFR-J (A1-B2) and Octanove (C1-C2) word lists, CC BY-SA 4.0. Definitions come from WordNet, so some are terse. Phonetics are empty.
- `scripts/dialogs.py`: DailyDialog (CC BY-NC-SA 4.0, **non-commercial**) to scenarios. `draft` asks Claude to write scenarios into `data/scenarios_review.json`, you edit and set `"approved": true`, then `approve` loads them. Hand-written scenarios are never overwritten.

## Deploy

The root `Dockerfile` and `../render.yaml` build one image that serves this API and the built frontend (from `api/static`, which exists only in the image). Set `DATABASE_URL` and optionally `ANTHROPIC_API_KEY` in Render. The container runs migrations and the seed on each start.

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
| POST | `/placement` | `{answers:[{question_id, choice}]}` sets level (see Rules), enrols starter words, returns the score and `by_level` |
| GET | `/scenarios?level=` | list; **`GET /scenarios/{id}` is public, for the Pipecat bot** |
| GET | `/dashboard` | next scenario, recommendations, streak, words learned, daily goals |
| POST | `/sessions` | start a session for a scenario |
| POST | `/sessions/{id}/complete` | `{messages:[{role,text,fix?}], seconds}` runs the analysis, updates score, level, streak, vocab, and returns `new_badges` (ids of badges this session earned) |
| GET | `/sessions`, `/sessions/{id}` | history and one session with transcript and analysis |
| GET | `/vocab`, `/vocab/review` | all words with status, and the cards due now |
| POST | `/vocab/{word_id}/review` | `{grade: "again" | "good"}` |
| POST | `/vocab` | add words to review by `word_ids` or `words` |
| POST | `/vocab/words` | `{word, pos, level, definition?, example?}` a learner adds a word of their own (private to them). `pos` is one of noun, verb, adjective, adverb, pronoun, preposition, conjunction, determiner, interjection, phrase (short forms like `adj.` are accepted); `level` is A1 to C2. Returns `{word, existing}`; `existing` is true when the shared list already had that word and part of speech and it was just added to their review. Errors: 422 `word_invalid`, `pos_invalid`, `level_invalid`, `text_too_long`; 409 `already_in_list` or `too_many_words` (300 per learner) |
| POST | `/vocab/words/import` | `{rows: [{word, pos, level, definition?, example?}, ...]}` (up to 300; the page reads a CSV or JSON file into these). Each row is added on its own; returns `{added, existing, skipped: [{row, word, reason}]}` with the same reason codes as above |
| DELETE | `/vocab/{word_id}` | remove a word the learner added (204); shared words and other learners' words give 404 |
| GET | `/progress` | CEFR bar, last 7 days of minutes, recent sessions |
| GET | `/achievements` | XP, current and longest streak, the last 12 weeks of practice for the calendar, and 11 badges with progress. Also awards any badge earned since the last visit (`new_badges`) |
| GET | `/health` (no `/api`) | database check |

## Rules (constants at the top of each file in `app/services/`)

- **Placement:** 25 questions, five each for A1, A2, B1, B2 and C1, easiest first. Walking up from A1, a level is passed with 60% right (3 of 5). The learner starts at the last level they pass before the first they fail, so a lucky guess on a hard level cannot place anyone above a level they failed; failing A1 starts at A1, and C2 is not tested. The response includes `by_level` (right and asked per level). Unanswered questions count as wrong.
- **Level progress:** a finished session adds `(score - 50) // 5` points (0 to 10). 100 points moves up one level, up to C2.
- **Streak:** a UTC day counts after 60 seconds of speaking. The current streak ends yesterday if today has no practice yet; the longest streak is kept for badges.
- **XP:** 2 per whole minute spoken plus 20 per finished conversation. It is computed from existing data and only ever goes up.
- **Badges:** first conversation, 10 and 25 conversations, 3, 7 and 30 day streaks (longest streak counts), 30 and 120 minutes spoken, 10 and 50 words learned, and a score of 90 or more. They are checked after each conversation and whenever `/achievements` is read, so existing learners get the ones they already earned. Only the moment a badge was earned is stored (table `user_badges`, migration `0002`), so an earned badge is never lost, for example when a word is later forgotten. Badge names and descriptions live in the frontend (English and Vietnamese); the API sends ids, targets and progress. Adding a badge is one line in `app/services/badges.py`.
- **Daily goals:** speak for `daily_goal_min` (default 10), review 5 words, finish 1 scenario.
- **Vocabulary review:** simplified SM-2. "good" gives intervals of 1, 3, then `interval * ease` days. "again" resets and comes back in 10 minutes. A word is *learned* after 3 good reviews in a row.
- **Session analysis:** Claude (`ANALYSIS_MODEL`, default `claude-sonnet-5-5`) returns score, corrections, used target words and new words. Without `ANTHROPIC_API_KEY`, or if the call fails, heuristics built from the corrections the client sent are used. The response says which one ran (`analysis.source`). The explanations, headline and notes are written in the learner's `ui_lang` (English or Vietnamese); the learner's own English phrases and the word being corrected are never translated.

## Content: scenarios and placement questions

Both live in `app/seed_data.py` and are written to the database by `scripts/seed`, which the Docker image runs on every start, so editing the file and deploying is all it takes. The seed updates rows by id (scenarios) or position (questions) and never overwrites scenarios that came from an importer.

- **Scenario:** `id` (a slug), `title`, `level`, `minutes`, `description`, `goal`, `opener` (the teacher's first line), exactly four distinct `targets`, and the Vietnamese `title_vi`, `description_vi`, `goal_vi`. The API sends the Vietnamese text as `i18n.vi`; a scenario without it shows in English. The opener and targets are the English being practised, so they are never translated. There are 20 scenarios from A1 to C2.
- **Placement question:** `position`, `level`, `prompt`, four `options` and the index of the right `answer`. Keep five per level, in order from easiest to hardest, and spread the right answers over the four positions.
- `tests/test_content.py` checks all of this (unique slugs, four distinct targets, real Vietnamese text, five questions per level, no repeated options, right answers not always in one position), so a mistake fails a test instead of reaching learners. Migration `0003` added the Vietnamese columns and the question level.

## Data importers

- `scripts/import_vocab.py`: CEFR-J (A1-B2) and Octanove (C1-C2) word lists, CC BY-SA 4.0. Definitions come from WordNet, so some are terse. Phonetics are empty.
- `scripts/dialogs.py`: DailyDialog (CC BY-NC-SA 4.0, **non-commercial**) to scenarios. `draft` asks Claude to write scenarios into `data/scenarios_review.json`, you edit and set `"approved": true`, then `approve` loads them. Hand-written scenarios are never overwritten.

## Deploy

The root `Dockerfile` and `../render.yaml` build one image that serves this API and the built frontend (from `api/static`, which exists only in the image). Set `DATABASE_URL` and optionally `ANTHROPIC_API_KEY` in Render. The container runs migrations and the seed on each start.

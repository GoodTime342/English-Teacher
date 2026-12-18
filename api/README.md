# Parlavo API

FastAPI + Postgres (Neon). Identity is an anonymous device id (header `X-Device-Id`, created by the frontend); real auth comes later.

## Run

```bash
cd api
uv sync
cp .env.example <dotenv file>            # name it .env and set DATABASE_URL (Neon connection string)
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
| GET | `/auth/config` | `{google_client_id}`; null when Google sign-in is not set up |
| GET | `/auth/nonce` | a one-time nonce (5 minutes) the Google credential must carry |
| POST | `/auth/google` | `{credential}` from Google's button: verifies it, signs in (or creates / claims the account) and sets the `tw_session` cookie. Returns `{user, how}`, `how` = `login`, `claimed` or `created` |
| POST | `/auth/register` | `{email, password, name?}`: makes an account (a guest profile becomes it and keeps its progress) and signs in. 422 `invalid_email` / `weak_password`, 409 `email_taken` / `already_signed_in`. Returns `{user, how}` |
| POST | `/auth/login` | `{email, password}`: signs in; 401 `invalid_credentials` (the same for a wrong password and an unknown email), 429 after 8 wrong passwords for an address in 15 minutes |
| POST | `/auth/logout` | ends the session and clears the cookie (204) |
| GET, PATCH | `/users/me` | profile, settings (`fix_on`; `pace` = `Slow`, `Normal` or `Fast`; `daily_goal_min` 1 to 240; `ui_lang` = `English` or `Vietnamese`). Invalid values are rejected with 422 |
| GET | `/placement/questions` | questions without answers (no header needed) |
| POST | `/placement` | `{answers:[{question_id, choice}]}` sets level (see Rules), enrols starter words, returns the score and `by_level` |
| GET | `/scenarios?level=` | list; **`GET /scenarios/{id}` is public, for the Pipecat bot** |
| GET | `/dashboard` | next scenario, recommendations, streak, words learned, daily goals |
| POST | `/sessions` | start a session for a scenario |
| GET | `/llm/status` | `{configured, ok, model, detail}`: whether Gemini is set up and answered last time (`detail`: `no_key` or why a call failed). Uses the outcome of the last call if it is under two minutes old, else makes one tiny probe call |
| POST | `/vocab/{id}/review` | grade a word (the web app derives the grade from the learner's answer: right = good, right with hint = hard, wrong = again): body `{grade: again|hard|good|easy}`; moves its memory level and sets when it is due (answer: the word with `srs_level`, `lapses`, `due_at`, `status`) |
| GET | `/path` | the learner's learning path with today's tasks and the state of each stage, or `{path: null}` |
| PUT | `/path` | `{target_level, minutes}` (5-180): make or remake the path; the target must be above the learner's level (`422 target_not_higher`); 10 an hour (`429 rate_limited`). Gemini writes the texts, templates when it cannot (`source`: `llm` or `rules`) |
| DELETE | `/path` | remove it |
| GET | `/vocab/schedule` | `{total, due_now, new, learned, levels: [{level, wait_hours, count}], forecast: [{date, count}] (7 days from today), next_due_at}` |
| GET | `/news/topics` | the topics to choose from `{topics: [{id, en, vi}], mine}` (a learner's choice is `settings.news_topics`) |
| GET | `/news?topics=&levels=B1,B2&max_minutes=&kind=&limit=&offset=` | the newest articles: `{items: [{id, title, title_vi, summary, kind full|brief, topic, source_name, published_at, image, level, minutes, words, new_words, translated}], more, refreshing}`. No `topics` means the learner's own topics (or all if none), `topics=all` every topic. Starts reading the feeds in the background when the news is old |
| GET | `/news/{id}` | an article: `paragraphs` (full) or the summary and `url` (brief), `translation` (Vietnamese, when made), `translating`, `license`, and `suggested`: the words worth adding with meaning and `forms` to mark |
| POST | `/news/{id}/translate` | start the Vietnamese (background, once, shared); 503 `ai_off`, 429 over 30 an hour |
| GET | `/pronunciation/sounds` | the 40 sounds of English (American IPA): `{ipa, kind: vowel|consonant, examples: [{word, ipa}], tip_vi, tip_en}` |
| GET | `/pronunciation/words` | 72 words learners find hard: `{word, ipa, focus}` |
| GET | `/pronunciation/ipa?text=` or `?words=a,b` | IPA from CMUdict: `{words: [{word, ipa|null}], ipa}` |
| POST | `/pronunciation/assess` | body `{target (English text up to 200 chars), audio (base64 of a 16 kHz mono WAV up to 20 s)}`; Gemini listens and answers `{assessment: {heard, overall, words: [{word, score, ipa, said, problem, tip}], sounds, summary, practice}, best, tries}`. 422 `target_invalid|not_wav|too_long|too_big|empty`, 429 over 60 an hour, 502 `ai_failed`, 503 `ai_off` (no key) |
| GET | `/pronunciation/progress` | `{items: [{target, best, tries, last_at}], average}`: the learner's best score and tries for each thing practised |
| POST | `/assistant/chat` | the chatbot assistant (the round chat button): body `{messages: [{role, text}]}` (the learner last), answer `{reply, source}` (`llm` or `scripted`: a dictionary lookup and a few small-talk answers). 120 an hour per learner |
| POST | `/assistant/speech` | an answer read aloud by a hosted voice ([Cartesia](https://cartesia.ai)): body `{text}` (up to 800 characters), answer an `audio/wav`. Needs `CARTESIA_API_KEY` and `CARTESIA_VOICE_ID` (both can be set on the keys page, `CARTESIA_MODEL` is optional); without them 503 `voice_not_set_up` and the page reads with the browser's own voice. Played in an audio element the browser cancels its echo from the microphone, so the learner can talk over her without headphones. 200 an hour per learner |
| POST | `/teachers/{id}/speech` | the English of a teacher's line read aloud when the learner presses its speaker, by the voice-cloning service of Multilingual-TTS on Modal (`POST /clone`, called from here so the Modal token stays on the server): body `{text}` (up to 800 characters), answer an `audio/wav`. Same settings as VoiceAgent-Engine: `TTS_URL`, `TTS_MODAL_KEY` / `TTS_MODAL_SECRET`, `TTS_API_KEY`, `TTS_REF_AUDIO` / `TTS_REF_TEXT`, `MODEL_CONNECT_TIMEOUT_S` / `MODEL_REQUEST_TIMEOUT_S`. The voice is the teacher's own clip, uploaded on the admin page (`/admin/teachers`, below), else `TTS_REF_AUDIO`; a failure is logged with its code (never the text); `GET /teachers` says which teachers have one (`has_voice`). 404 `teacher_not_found`, 503 `voice_not_set_up` (the page then reads it with the browser's voice), 502 `voice_unavailable` (also when the service is asleep), 429 `rate_limited` (300 an hour per learner) |
| GET | `/teachers/{id}/clip` | for the voice bot only (VoiceAgent-Engine), which speaks a spoken chat in the teacher's voice: the teacher's own clip, with header `X-API-Key: <VOICE_BOT_API_KEY>` (the bot's `VA_VOICE_API_KEY`). Never for a browser: the clip is what the voice is cloned from. 204 when the teacher has no clip of their own (the bot uses its default voice), 404 `teacher_not_found`, 401 `bad_key`, 503 `voice_bot_off` without `VOICE_BOT_API_KEY` |
| GET, PUT, DELETE | `/admin/teachers`, `/admin/teachers/{id}/voice` | admins only: the teachers' voices (the *Teacher voices* tab). `GET /admin/teachers` lists every teacher with the voice that reads it (`source`: `own`, `default`, `none`) and what is set up (`service`, `storage`, `default_voice`). `PUT …/voice` takes the clip as the body (`Content-Type` wav, mp3, m4a, flac or ogg; 1 to 30 s for a WAV; up to 4.5 MB) and the words said in it, optional, in `?text=`; it is stored in R2 under a new name (`voices/<id>/<random>.<ext>`), recorded in `teacher_personas.voice["clone"]` and used at once (no deploy); the clip it replaces is deleted. 422 with the reason (`clip_type`, `clip_too_small`, `clip_too_large`, `clip_unreadable`, `clip_length`), 503 `storage_off` without R2. `GET …/voice` is the clip itself, `DELETE …/voice` removes it, `POST …/voice/try` `{text?}` reads a sentence in the cloned voice (502 with the code, e.g. `unreachable` while the service sleeps). Uploads and removals are in the admin log (`voice_set`, `voice_clear`) |
| GET, POST, DELETE | `/admin/orders`, `/admin/orders/{code}/check`, `/admin/users/{id}/premium` | admins only. `GET /admin/orders?status=&q=&limit=&offset=` lists the orders. `POST …/check` asks PayOS and settles the order (404 `not_found`, 503 `payments_not_set_up`, 502 `payos_unreachable` / `payos_failed`). `POST …/premium` `{days}` (1–366) gives Premium, `DELETE …/premium` ends it (409 `account_required` for a guest, `cannot_target_admin`). All are in the admin log |
| GET, POST, PUT, PATCH, DELETE | `/admin/scenarios`, `/admin/scenarios/{id}` | admins only. `GET` lists all, hidden too (with `sessions`, `builtin`); `POST` adds; `PUT` replaces the content; `PATCH {active}` hides or shows; `DELETE` removes (409 `scenario_builtin` or `scenario_in_use`). All changes are in the admin log |
| GET, POST, PUT, DELETE | `/admin/words`, `/admin/words/{id}` | admins only: the shared word list. `GET ?q=&level=&limit=&offset=` (`level` a CEFR level or `none`); `POST` adds, `PUT` replaces the entry (409 `word_exists`, `word_builtin`), `DELETE` removes (409 `word_builtin`, `word_in_use`) |
| GET, POST, PUT, PATCH, DELETE | `/admin/questions`, `/admin/questions/{id}` | admins only: the placement test. `PATCH {active}` hides or shows; `DELETE` removes (409 `question_builtin`); 409 `last_question` when none would be left |
| GET, POST, PUT, PATCH, DELETE | `/admin/personas`, `/admin/personas/{id}` | admins only: the teachers' profiles. `PATCH {status}` (`draft` or `published`); `DELETE` (409 `teacher_default`, `teacher_builtin`, `teacher_in_use`); 422 for what English Tutor could not read |
| GET, PATCH | `/admin/news`, `/admin/news/{id}` | admins only. `GET ?show=all|shown|hidden&q=` lists articles; `PATCH {hidden}` hides one from learners or shows it again |
| POST | `/sessions/{id}/reply` | the teacher's next line: body `{messages: [{role: user|assistant, text}]}` (the conversation so far, the learner last), answer `{reply, source}` with `source` `llm` (Gemini) or `scripted`. 409 when the session has ended, 429 above 120 replies an hour per learner |
| POST | `/sessions/{id}/complete` | `{messages:[{role,text,fix?}], seconds}` runs the analysis, updates score, level, streak, vocab, and returns `new_badges` (ids of badges this session earned) |
| GET | `/sessions`, `/sessions/{id}` | history and one session with transcript and analysis |
| PATCH | `/users/me` | `{name?, goal?, settings?}`; the name is trimmed and its spaces squeezed (80 characters at most) |
| POST | `/users/me/avatar/upload` | `{content_type, size}` step 1 of a new profile picture: `{image_key, url, headers}`, a link (5 minutes) to `PUT` the file to, in the learner's `avatars/<id>/` folder. 503 `images_disabled`, 422 `image_invalid` or `image_too_big` (150 KB at most; webp, jpeg or png) |
| PUT | `/users/me/avatar` | `{image_key}` step 2: use the uploaded file as the profile picture (checked: in their avatar folder, there, small, an image); the old file is deleted. 422 for a file that is not acceptable |
| DELETE | `/users/me/avatar` | remove the profile picture (the file is deleted). The user (`GET /users/me` and wherever a user is sent) carries `avatar` (a link or null) and `avatars_enabled` |
| GET | `/billing` | the price and the learner's plan: `{enabled, account, premium, premium_until, products: [{id, name, amount (VND), days}], orders}` (the last 10 paid) |
| POST | `/billing/checkout` | `{product}`: makes a PayOS payment link, returns `{order, checkout_url}` (201). 403 `account_required` (a guest cannot pay), 422 `unknown_product`, 429 `rate_limited` / `too_many_pending`, 503 `payments_not_set_up`, 502 `payos_failed` / `payos_unreachable` |
| GET | `/billing/orders/{code}?cancelled=` | one of the learner's orders; while pending PayOS is asked and a paid order is settled (Premium extended, once). `cancelled=true` closes a pending one |
| POST | `/billing/webhook` | PayOS's call when a payment is made, **no sign-in**: believed only when its HMAC signature (checksum key) matches and the amount is the order's. 400 `bad_signature` |
| GET | `/vocab/progress` | today's word reviews against the daily goal (`REVIEW_TARGET`, 5) and the vocabulary streak: `{goal, today, done, streak, longest, at_risk, week: [{date, day, reviews, met}]}`. A word counts once a day, the first time it is reviewed (`daily_activity.reviews`); a day counts toward the streak when it reached the goal; a streak not yet kept up today still counts to yesterday, and `at_risk` says it ends tonight unless the goal is reached |
| GET | `/vocab`, `/vocab/review` | all words with status (each has `image`, a link or null), and the cards due now; `/vocab` also says `images_enabled` and `picture_search` |
| DELETE | `/vocab/{word_id}` | takes the word out of the learner's list: a word they added is deleted; a word of the app dictionary only leaves the list (and its progress) and stays in the dictionary. 404 for someone else's word or a dictionary word that is not in the list |
| POST | `/vocab/{word_id}/review` | `{grade: "again" | "good"}` |
| POST | `/vocab` | add words to review by `word_ids` or `words` |
| GET | `/vocab/dictionary?q=&limit=&offset=` | search the **app dictionary** (the shared words; a learner's own words are never in it): words that start with `q`, the exact word first, then lower levels, then alphabetical. Returns `{total, items}`, each item `{id, word, pos, level, phonetic, definition, example, image, in_my_list}`. `limit` 1 to 50 (default 8). With no `q` only `total` (the size of the dictionary) comes back |
| GET | `/vocab/pictures/find` | the learner's "find pictures" run: `{running, busy, total, done, found, no_match, stopped, finished_at, waiting, available}` (`waiting`: words a run would work on; `busy`: somebody else's run is going) |
| POST | `/vocab/pictures/find` | start a run for up to 20 words on the learner's list that have no picture (background; 409 `nothing_to_find` or `busy`, 503 when the picture search or storage is off) |
| GET | `/packs` | the word **packages** (a set cut into parts of at most 65 words), each `{id (toeic-500-3), set, part, parts, title, title_vi, description, description_vi, source, license, url, total, added, known, left}` for this learner (only words the dictionary has are counted) |
| GET | `/packs/{id}/words` | the whole package in order, each `{id, word, pos, level, status}` with `status` added, known or todo |
| GET | `/packs/{id}` | one set and its next word: `{pack, word}` where `word` is the first word of the set the learner neither has nor knows (a dictionary item), or null when they are through |
| POST | `/packs/{id}/words/{word_id}/add` | put the word on the learner's list, answer like `GET /packs/{id}` |
| POST / DELETE | `/packs/{id}/words/{word_id}/known` | say the learner already knows the word (not offered again) / take that back |
| GET | `/vocab/pictures` | how many words added in the last 3 days have a picture: `{days, recent, recent_with_picture, total, with_picture, words}` where `words` names the recent words, those without a picture first |
| POST | `/vocab/dictionary/{word_id}` | put a word of the app dictionary on the learner's own list (nothing is copied; adding twice keeps the progress). Returns `{word, already}`. 404 for a word that is not in the app dictionary (a learner's own, someone else's, or unknown) |
| GET | `/vocab/{word_id}/picture-candidates?q=&count=` | pictures found on the web for a word on the learner's list (an empty `q` searches for the word plus the first telling words of its meaning). Returns `{query, provider, items: [{url, thumb, title, page, credit, width, height}]}`. 503 `picture_search_off`, 429 `search_quota` or `rate_limited`, 502 `search_failed`, 409 `has_picture` (a shared word that already has one) |
| POST | `/vocab/{word_id}/picture` | `{url, credit?}` the learner picked one: the server downloads it, shrinks it to a WebP of at most 150 KB, stores it in the bucket and attaches it (the old file of a word the learner made is deleted). 422 `fetch_blocked`, `fetch_not_image`, `fetch_too_big`; 502 `fetch_failed` |
| POST | `/vocab/{word_id}/auto-picture` | the same without choosing: the first of the top 4 results that downloads. 404 `no_picture_found` |
| POST | `/vocab/words` | `{word, pos, level, definition?, example?}` a learner adds a word of their own (private to them). `pos` is one of noun, verb, adjective, adverb, pronoun, preposition, conjunction, determiner, interjection, phrase (short forms like `adj.` are accepted); `level` is A1 to C2. Returns `{word, existing}`; `existing` is true when the shared list already had that word and part of speech and it was just added to their review. Errors: 422 `word_invalid`, `pos_invalid`, `level_invalid`, `text_too_long`; 409 `already_in_list` or `too_many_words` (300 per learner) |
| POST | `/vocab/words/import` | `{rows: [{word, pos, level, definition?, example?}, ...]}` (up to 300; the page reads a CSV or JSON file into these). Each row is added on its own; returns `{added, existing, skipped: [{row, word, reason}]}` with the same reason codes as above |
| POST | `/vocab/images` | `{content_type, size}` step 1 of adding a picture: returns `{image_key, url, headers}`, a link (valid 5 minutes) to `PUT` the file to. 503 `images_disabled` when no bucket is set up; 422 `image_invalid` (only `image/webp`, `image/jpeg`, `image/png`) or `image_too_big` (over 150 KB) |
| PUT | `/vocab/{word_id}/image` | `{image_key}` step 2: attach the uploaded picture to a word the learner added (the API checks the file exists, is an image and is small; replaces the old one). `POST /vocab/words` also takes `image_key`, and an `image` link (https) |
| DELETE | `/vocab/{word_id}/image` | remove the picture of a word the learner added |
| DELETE | `/vocab/{word_id}` | remove a word the learner added (204); shared words and other learners' words give 404 |
| GET | `/progress` | CEFR bar, last 7 days of minutes, recent sessions |
| GET | `/achievements` | XP, current and longest streak, the last 12 weeks of practice for the calendar, and 11 badges with progress. Also awards any badge earned since the last visit (`new_badges`) |
| GET | `/health` (no `/api`) | database check |

## Rules (constants at the top of each file in `app/services/`)

- **Placement:** 25 questions, five each for A1, A2, B1, B2 and C1, easiest first. Walking up from A1, a level is passed with 60% right (3 of 5). The learner starts at the last level they pass before the first they fail, so a lucky guess on a hard level cannot place anyone above a level they failed; failing A1 starts at A1, and C2 is not tested. The response includes `by_level` (right and asked per level). Unanswered questions count as wrong.
- **Level progress:** a finished session adds `(score - 50) // 5` points (0 to 10). 100 points moves up one level, up to C2.
- **Streak:** a day counts after 60 seconds of speaking. Days begin at midnight in `APP_TIMEZONE` (default `Asia/Ho_Chi_Minh`, see `app/services/clock.py`), for every streak, daily goal, XP cap and the leaderboard's week. The current streak ends yesterday if today has no practice yet; the longest streak is kept for badges.
- **XP:** 2 per whole minute spoken plus 20 per finished conversation. It is computed from existing data and only ever goes up.
- **Badges:** first conversation, 10 and 25 conversations, 3, 7 and 30 day streaks (longest streak counts), 30 and 120 minutes spoken, 10 and 50 words learned, and a score of 90 or more. They are checked after each conversation and whenever `/achievements` is read, so existing learners get the ones they already earned. Only the moment a badge was earned is stored (table `user_badges`, migration `0002`), so an earned badge is never lost, for example when a word is later forgotten. Badge names and descriptions live in the frontend (English and Vietnamese); the API sends ids, targets and progress. Adding a badge is one line in `app/services/badges.py`.
- **Daily goals:** speak for `daily_goal_min` (default 10), review 5 words, finish 1 scenario.
- **Vocabulary review:** simplified SM-2. "good" gives intervals of 1, 3, then `interval * ease` days. "again" resets and comes back in 10 minutes. A word is *learned* after 3 good reviews in a row.
- **Session analysis:** Gemini, called through OpenRouter (`ANALYSIS_MODEL`, default `google/gemini-3.1-flash-lite`; `app/services/openrouter.py`) returns score, corrections, used target words and new words. The assistant, the legacy teacher, the learning path, word meanings and example sentences use `TEXT_MODEL` (default `anthropic/claude-haiku-5.5`); the news is translated with `GEMINI_API_KEY` straight to Gemini (`NEWS_MODELS` and `NEWS_FAST_MODELS`, Gemini model names; without that key it is not translated). Without `OPENROUTER_API_KEY`, or if the call fails, heuristics built from the corrections the client sent are used. The response says which one ran (`analysis.source`). The explanations, headline and notes are written in the learner's `ui_lang` (English or Vietnamese); the learner's own English phrases and the word being corrected are never translated.

## News

`app/services/news_feeds.py` lists the feeds and which may be read in full (Global Voices, CC BY 3.0; NASA, public domain) or only as headline and summary (BBC, The Guardian, NPR). `news.refresh()` reads them (in the background, at most every 30 minutes, also `python -c "from app.services import news; news.refresh()"`), stores each new article with its level, minutes and the dictionary words in it (`news_text.analyse`, using the CEFR levels of the app dictionary), and drops what is over 14 days old or beyond 400 articles. The level cut-offs in `news_text.analyse` were set against simple texts (A1-A2), Simple English Wikipedia (B1-B2), Global Voices and NASA (B2-C1). Translation (`news.translate`) sends the paragraphs to Gemini (`app/services/gemini.py`, `GEMINI_API_KEY`) in chunks and checks the count comes back right (else paragraph by paragraph). Migration 0014.

`NEWS_FULLTEXT=1` (default off) makes `GET /news/{id}` read the whole article of a BBC, Guardian or NPR item from its page the first time it is opened (`news_fetch.fetch`: the structured data of the page, else its `<article>`, without bylines, "share" lines and the headline again; only those three hosts, 10 s, 3 MB), store it with its real words, minutes and level, and drop it (with its translation) after `FULL_DAYS` = 3 days (`news.drop_old_bodies`, run by each refresh). A page that fails is not tried again for 30 minutes (`can_read_full` in the answer says so). A translation made while only the summary was known is redone for the whole text. Migration 0015 adds `full_at`.

## Word sets

`data/word_packs.json` (committed) is made by `uv run python -m scripts.build_packs` from the TOEIC / Business / New General Service Lists (CC BY-SA 4.0, newgeneralservicelist.com) and the CEFR-J / Octanove lists. Words are matched to the app dictionary when first needed (`app/services/packs.py`). After `import_vocab`, run `uv run python -m scripts.import_pack_words` once to add the set words the dictionary lacks (meaning and example from WordNet; level B1 or B2, an estimate): TOEIC first 500 goes from about 360 to about 494 words. A learner's "known" words are the `known_words` table (migration 0012, which also adds `user_vocab.added_at` for the picture progress).

## Content: scenarios and placement questions

Both live in `app/seed_data.py` and are written to the database by `scripts/seed`, which the Docker image runs on every start, so editing the file and deploying is all it takes. The seed updates rows by id (scenarios) or position (questions) and never overwrites scenarios that came from an importer, or scenarios and questions that an admin edited.

- **Scenario:** `id` (a slug), `title`, `level`, `minutes`, `description`, `goal`, `opener` (the teacher's first line), exactly four distinct `targets`, and the Vietnamese `title_vi`, `description_vi`, `goal_vi`. The API sends the Vietnamese text as `i18n.vi`; a scenario without it shows in English. The opener and targets are the English being practised, so they are never translated. There are 20 scenarios from A1 to C2.
- **Placement question:** `position`, `level`, `prompt`, four `options` and the index of the right `answer`. Keep five per level, in order from easiest to hardest, and spread the right answers over the four positions.
- `tests/general/test_content.py` checks all of this (unique slugs, four distinct targets, real Vietnamese text, five questions per level, no repeated options, right answers not always in one position), so a mistake fails a test instead of reaching learners. Migration `0003` added the Vietnamese columns and the question level.

## Data importers

- `scripts/import_vocab.py`: CEFR-J (A1-B2) and Octanove (C1-C2) word lists, CC BY-SA 4.0. Definitions come from WordNet, so some are terse. Phonetics are empty.
- `scripts/dialogs.py`: DailyDialog (CC BY-NC-SA 4.0, **non-commercial**) to scenarios. `draft` asks Gemini to write scenarios into `data/scenarios_review.json`, you edit and set `"approved": true`, then `approve` loads them. Hand-written scenarios are never overwritten.

## Deploy on Railway (Singapore)

The same image runs on Railway. Put the service in the region of the database (Neon is in Singapore) and it is as fast as it gets.

1. **New project, Deploy from GitHub repo**, pick `English-Teacher`, branch `main`. Railway finds the root `Dockerfile` by itself.
2. Service **Settings**: **Region: Southeast Asia (Singapore)**; **Networking, Generate Domain** (the public address); optionally **Healthcheck Path** `/health`.
3. **Variables** (the RAW editor takes one `NAME=value` per line): `DATABASE_URL`, `SECRETS_MASTER_KEY` (the **same** as before, or the keys saved on the `/env` page cannot be read), `ADMIN_EMAILS`, `OPENROUTER_API_KEY`, `GOOGLE_CLIENT_ID`, the `R2_*` ones, `TEACHER_ENGINE` and `ENGLISH_TUTOR_*`, and `VITE_BOT_URL` **before the first build** (the page is built with it).
4. `PUBLIC_URL`: the address of the site (the generated domain, later your own). The links in emails use it; without it they use `RAILWAY_PUBLIC_DOMAIN`.
5. Google Cloud Console, the OAuth client, **Authorized JavaScript origins**: add the address. The English Tutor service must allow it too.
6. Custom domain: service **Settings, Networking, Custom Domain**, then create the CNAME that Railway shows at your DNS.

What differs from Render: `RENDER_DEPLOY_HOOK_URL` does nothing here, so the "Redeploy now" button is off. Keys saved on the `/env` page still work at once; redeploy from Railway when you want a clean start. The guards that keep the testing switches off (`GOOGLE_FAKE_TOKENS`, the "log" mail provider) recognise `RAILWAY_*` as well as `RENDER`, and the `/env` page cannot set `RAILWAY_*` variables.

## Deploy

The root `Dockerfile` and `../render.yaml` build one image that serves this API and the built frontend (from `api/static`, which exists only in the image). Set `DATABASE_URL` and optionally `OPENROUTER_API_KEY` in Render. The container runs migrations and the seed on each start.

## API keys page (`/env`)

Admins (a Google account whose verified email is in `ADMIN_EMAILS`, comma separated) can set the API keys from the web app, at **`/env`** (the Keys tab of `/admin`), instead of editing Render's environment. Typing a key and pressing **Save and redeploy** stores it, uses it at once and asks Render to redeploy.

- **The list never carries a value.** `GET /admin/keys` says, for each key, whether it is set, where it comes from (`admin`: set on this page, `env`: Render's environment, `none`) and its last four characters (nothing for a value under 12 characters). No log line or error carries a value, and responses carry `Cache-Control: no-store`. The eye button in a box only shows what is being typed.
- **An admin can look at the value in use of one key** (`POST /admin/keys/{name}/reveal`): the lock button on a row. It answers `{name, value, source}` where `source` is `admin` (saved on this page) or `env` (it comes from the server settings, i.e. Render's Environment, for the listed keys only; a value saved on the page wins over it and removing that one brings the Render one back). The page asks first (the confirmation warns that a shared screen or a meeting will see it too), shows the value for 30 seconds with a Copy button, then hides it. Safeguards: admins only; at most 10 looks per admin every 10 minutes (a failed look counts too; `429 too_many_reveals`); every look is in the admin log (`key_view`) with the key's **name** (`NAME (server settings)` for one that comes from Render) and never its value; never cached. A key that is set nowhere has nothing to show (`404 not_set`). `403 not_revealable` for the keys listed in `GUARDING_KEYS` (the ones that guard a `SENDS_KEYS` URL: `ENGLISH_TUTOR_API_KEY` and `ENGLISH_TUTOR_TOKEN_SECRET`), whatever their source, and the page shows no lock button on them: changing `ENGLISH_TUTOR_URL` needs those keys typed again, and a hijacked session that could read them first would get around that. `409 cannot_decrypt` when `SECRETS_MASTER_KEY` is not the one that stored it. The trade-off: a hijacked admin session can read the value of every key in the list (those saved here and those from Render), ten at a time, where before it could only overwrite them. Keys of services that guard a URL stay out of reach.
- **Stored encrypted** in `app_secrets` (migration 0031) with a Fernet key, `SECRETS_MASTER_KEY`. A stored key replaces the environment variable of the same name; **Remove** (`DELETE /admin/keys/{name}`) brings the environment's value back. Saving applies the keys to the running process straight away (`services/secret_store.py`) and again at every start.
- **Three kinds of name** can be set (`services/secret_store.py`):
  - the **listed keys** (`EDITABLE`: OpenRouter, English Tutor, R2, Google client id, picture search, email), one box each;
  - plain **settings** listed in `CONFIG` (for example `ANALYSIS_MODEL`, `NEWS_FULLTEXT`): the value is checked against the setting's type and used at once, so the AI model can be changed without a manual redeploy;
  - **new variables** from the "Add a variable" form: any name in `CAPITALS_DIGITS_UNDERSCORES` (2 to 64 characters; at most 100 are kept). Like Railway's variables: **One by one** gives a row per variable (**Add another**; pasting `NAME=value` lines into a name box makes one row each), and **RAW editor** shows them all as text, one `NAME=value` per line (blank lines, `#` comments, `export ` and quotes are handled; a bad line is reported by its number only, and if any line is refused none is saved), up to 100 per request. Switching between the two keeps what was typed. What is typed shows by default (the eye button hides it for a shared screen); a saved value is never sent back except through reveal. It becomes an environment variable of the running app, so it does nothing until some code reads it by that name. Removing it puts back what Render had.
  - **`ENGLISH_TUTOR_URL`** (where the English Tutor key is sent) may be changed only **together with `ENGLISH_TUTOR_API_KEY` and `ENGLISH_TUTOR_TOKEN_SECRET` typed again** in the same save (`422 url_needs_keys` otherwise), and must be `https://`. Whoever knows the keys can point them anywhere; a hijacked admin session, which does not, cannot send the keys in use to a server of its own. Saving the same URL again, or removing it, needs nothing.
  - **Never** settable: every other setting of the app (`DATABASE_URL`, `SECRETS_MASTER_KEY`, `ADMIN_EMAILS`, `RENDER_DEPLOY_HOOK_URL`, other service URLs that receive keys, the testing switches; a new setting is refused until it is added to `CONFIG` on purpose) and the names that change how the process runs (`PATH`, `PYTHONPATH`, `LD_*`, proxies, certificates, `RENDER*`, `PG*` ...). The server answers `422 reserved_key` (or `bad_name`, `invalid_value`, `bad_value` for a line break, `url_needs_keys`, `too_many`), with the refused variable's `name` (never its value). A variable saved when its name was allowed and refused since (it became a setting of the app, say) is no longer applied: the list marks it `ignored` and it can still be removed.
- **Redeploy** uses a Render deploy hook (`RENDER_DEPLOY_HOOK_URL`, *Service, Settings, Deploy Hook*): a URL that can only start a deploy, so it is much safer to keep than a Render API key. It is called at most once every two minutes (saving thirty values asks once), and its URL is never logged or returned. **Redeploy now** (`POST /admin/redeploy`, logged as `redeploy`) calls it without saving anything. Without the hook keys are still saved and in use at once, and the page says so.
- **Log:** every change is in the admin log (`key_set`, `key_clear`) with the key's name and never its value.

**Set up (once):** on Render set `SECRETS_MASTER_KEY` to the output of `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`, `RENDER_DEPLOY_HOOK_URL`, and `ADMIN_EMAILS` (the other developer's Google email). **Keep a copy of `SECRETS_MASTER_KEY` somewhere else: without it the stored keys cannot be read again** (the app then falls back to the environment's values and logs a warning). Without `SECRETS_MASTER_KEY` the page is read-only.

## Sign in with Google

Without it every browser is a separate guest profile (a random id in the browser, header `X-Device-Id`). With `GOOGLE_CLIENT_ID` set, the sign-in screen offers **Continue with Google** (or continue as a guest) and Settings offers it to a guest.

**Set up (once):** Google Cloud console, pick or create a project, then *APIs & Services*: **OAuth consent screen** (External, app name, your email), then **Credentials, Create credentials, OAuth client ID, Web application**. Under *Authorized JavaScript origins* add `https://talkwise-tszm.onrender.com` and `http://localhost:5174`. Copy the **Client ID** (it is public, not a secret) into Render as `GOOGLE_CLIENT_ID` and redeploy. There is no client secret to store: the page gets a signed credential from Google and the API checks its signature, audience, issuer, expiry and a one-time nonce.

**How it works:** the page asks `/auth/nonce`, gives it to Google's button, and posts the credential to `/auth/google`. The API verifies it with `google-auth` (Google's public certificates, cached an hour), requires a verified email, consumes the nonce, then starts a 30-day session: a random token in an **HttpOnly, SameSite=Lax** cookie (`Secure` over https), stored only as a sha256 hash in `auth_sessions`. Every request still needs `X-Device-Id`, which also acts as a CSRF guard. A guest who signs in **for the first time keeps their progress** (the guest profile becomes the account); signing in to an account that exists already opens that account, and the browser's guest data stays behind as a separate guest profile (merging is not built). Log out ends the session on the server.

Settings: `SESSION_DAYS` (default 30), `COOKIE_SECURE` (`auto`, `true`, `false`), `FORWARDED_HOPS` (default 0: the sign-in limits use the first address of `X-Forwarded-For`, which a caller can write; set it to the number of proxies in front of the app, 1 for one, so the address the proxies wrote is used. Check what your host sends first: a number that is too small makes everybody share one address). `GOOGLE_FAKE_TOKENS` is a test switch and the API refuses to start with it on Render. Migration 0010 adds `users.google_sub`, `users.email`, `auth_sessions`, `auth_nonces`. Not built: email and password accounts, an allow list, account deletion.

## Accounts with an email and password

Next to Google, on by default (`EMAIL_SIGNUP=false` turns it off; `/auth/config` tells the page with `password_login`). A guest who registers keeps their progress, exactly as with Google; a session is the same HttpOnly cookie. The password is checked as 8 to 128 characters and must not be the email; it is stored as `scrypt$n$r$p$salt$hash` (Python's `hashlib`, 16 MB and about 50 ms a check, a fresh random salt each time) and never returned by any endpoint. One account per address, whatever its case, counting Google accounts too. Logging in with an unknown address costs as long as a wrong password and gets the same answer. Wrong passwords are counted per address (8 per 15 minutes, in memory, so it resets on a restart and is per server process) on top of the 20 requests a minute per client.

Logging in to an account from a browser that has guest progress does not merge it. Migration 0011 adds `users.email_key` (unique) and `users.password_hash`. The address is confirmed and a password can be reset by email: see the next section.

## Confirming the address, and forgotten passwords

With mail set up, a new email account must confirm its address, and a password can be reset by email. Without mail nothing changes (no confirmation is asked for, and `/auth/forgot` answers 404; `/auth/config` says which with `email_confirmation`).

**Setting up mail.** Render's free plan blocks the usual mail ports (25, 465, 587), so use a service that takes mail over HTTPS. The easiest is **Brevo** (free, 300 emails a day, needs only a sender address you confirm, no domain): make an account, add and confirm a sender in *Senders*, make an API key, then set on Render `BREVO_API_KEY` (a secret: enter it yourself) and `EMAIL_FROM` (the confirmed sender address). **Resend** works too (`RESEND_API_KEY`, `EMAIL_FROM`) but only sends to other people from a domain you have verified. `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` give plain SMTP (for a host that allows it). `EMAIL_PROVIDER` (brevo, resend, smtp, log) picks one when several are set; `log` only writes the message to the server log, for local work (refused on Render). `EMAIL_FROM_NAME` is the sender's name (Parlavo). **`PUBLIC_URL`** is the address of the site that the links point to (on Render it defaults to the service's own address; it is never taken from a request).

**How it works.** `POST /auth/register` makes the account and sends a link (`/verify?token=...`, good for 24 hours); the learner can use the app at once, with a line asking to confirm. Until the link is opened, **logging in from another device is refused** (403 `email_unconfirmed`, with `POST /auth/resend` from the sign-in screen), and no password reset is sent. `POST /auth/change-email` fixes a typo (an unconfirmed password account only). `POST /auth/forgot` always answers `{ok: true}` and sends a link (`/reset?token=...`, good for 1 hour) only for a password account with a confirmed address, and to an address whose account signs in with Google a note saying to use *Sign in with Google* (no token), at most 3 an hour per address; `POST /auth/reset/check` and `POST /auth/reset` (new password) use it: it works once, ends every sign-in of the account and counts as confirming the address. Tokens are random, only their SHA-256 is stored (`email_tokens`, migration 0026, with `users.email_verified_at`), each is for the address it was sent to, and a new one makes the one before stop working (5 an hour per account). Messages are sent after the answer (so the answer's timing says nothing about an address; a refusal is logged with the provider's own reason, such as `brevo 401: Key not found`, never the key or a link) and in the learner's language (en or vi). Google accounts count as confirmed.

## Pictures (Cloudflare R2)

Word pictures live in an R2 bucket, never in Postgres: the database keeps only `vocab_words.image_key` (a name) or `image_url` (a link from an imported file). The page uploads straight to the bucket with a signed link from `POST /vocab/images`; `GET /vocab` returns each picture as a link (signed for 6 hours, or `R2_PUBLIC_URL/<name>` when the bucket is public). Without the four R2 values, pictures are off and the page hides the controls.

Set up (once, in the Cloudflare and Render dashboards; the values are secrets, so they are only ever environment variables):

1. Cloudflare dashboard, **R2**, create a bucket (for example `talkwise-words`). R2 may ask for payment details even though 10 GB a month is free, and it does not charge for downloads.
2. R2, **Manage API tokens**, create a token with **Object Read & Write** limited to that bucket. Keep its Access Key ID and Secret Access Key (shown once), and your Account ID (on the R2 overview page).
3. The bucket's **Settings**, **CORS policy**, so browsers may upload to it (replace the first address with your own):

   ```json
   [
     {
       "AllowedOrigins": ["https://talkwise-tszm.onrender.com", "http://localhost:5174"],
       "AllowedMethods": ["GET", "PUT"],
       "AllowedHeaders": ["Content-Type"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```
4. Render, the service's **Environment**: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`. Redeploy.
5. Optional: make the bucket public (R2 `r2.dev` address, or your own domain) and set `R2_PUBLIC_URL` to it. Pictures are then ordinary cacheable links instead of a fresh signed link on every page load. Names are random and unguessable, but anyone with a link can see that picture.

To try pictures locally without Cloudflare, start the API with `IMAGE_STORAGE=memory`: files are kept in the API process (lost on restart) and served from `/api/dev-uploads/` (which answer 404 in any other mode). `IMAGE_STORAGE=off` turns pictures off even if the R2 values are set. A picture uploaded and then abandoned (the form closed before adding) stays in the bucket; it is a few KB.

## Pictures for the shared words

The shared word list (about 9,800 words) can show pictures taken from two open sets. They are links kept in `vocab_words.image_url`, so no storage is involved (the R2 bucket above is only for pictures learners upload).

| Set | What | Licence | Words |
|---|---|---|---|
| `arasaac` | [ARASAAC](https://arasaac.org) pictograms, `https://static.arasaac.org/pictograms/<id>/<id>_300.png` | **CC BY-NC-SA 4.0: non-commercial use only**, credit "Sergio Palao, ARASAAC, Government of Aragon", derivatives must stay CC BY-NC-SA | about 3,130 (nouns, verbs, adjectives, adverbs) |
| `openmoji` | [OpenMoji](https://openmoji.org) emoji, from jsDelivr, pinned to one release | CC BY-SA 4.0 (commercial use allowed), credit required | about 320 nouns |

**Off by default.** Set `WORD_IMAGE_SETS` (comma separated, first = preferred, for example `arasaac,openmoji` or just `openmoji`) in the environment, in Render too, and restart. The Docker image runs `python -m scripts.import_images` on every start. It adds a picture to a shared word whose `image_url` is empty (or already one of these links), moves a word to another set if the preference changed, and removes the pictures of sets no longer listed. It never touches a word that has its own picture (`image_key`) or another link. Run it by hand from `api/` with `uv run python -m scripts.import_images`.

**Before turning on `arasaac`, check you may:** the licence excludes commercial products, services and publications. If Parlavo is, or may become, commercial, use `openmoji` only or ask ARASAAC (info@arasaac.org) for permission. The page shows the credit line under the vocabulary whenever a picture from a set is on screen.

**Which word gets which picture** is `data/word_images.csv` (`set,word,pos,url`). It is built from the sets' own lists by `uv run python -m scripts.build_word_images` (needs the network; about a minute). A word is matched on its spelling and part of speech; ARASAAC pictograms must be tagged with the same part of speech, a pictogram whose main keyword is the word beats one where it is a synonym, and OpenMoji is used only for an exact match with an emoji's own name (its loose tags are not). A random sample checked by eye was right for roughly 85 to 90% of words; some words with several meanings get a picture for another meaning. Put any wrong ones in `data/word_images_exclude.txt` (`word|pos`, with a `#` comment) and rebuild.

## Finding pictures on the web

Words without a picture can be given one found on the web: `GET /vocab/{id}/picture-candidates` offers a handful, `POST /vocab/{id}/picture` keeps the one picked, `POST /vocab/{id}/auto-picture` takes the first that works. Both search with the word and the telling words of its meaning and, when that finds nothing, again with one such word and then the word alone (`search_word` in `app/routers/pictures.py`). The server downloads the picture, shrinks it (Pillow) and stores it in the R2 bucket ("Pictures (Cloudflare R2)" above), so the search only works when that bucket is set up.

**Which search** (`IMAGE_SEARCH`, default `auto`):

| Value | What | Needs |
|---|---|---|
| `auto` | every search that is set up, asked in this order until there are enough pictures: Google (both values set), Pexels (key set), Pixabay (key set), then Openverse (always); one that fails or has used its allowance is skipped | |
| `pixabay` | [Pixabay](https://pixabay.com/api/docs/) free stock photos with long tag lists, abstract words included (so more verbs and adjectives get a picture); the Pixabay licence lets a copy be kept and used, also commercially | `PIXABAY_API_KEY` (free to register) |
| `pexels` | [Pexels](https://www.pexels.com/api/) free stock photos, same kind of licence | `PEXELS_API_KEY` (free to register) |
| `google` | Google Images through the Custom Search JSON API | `GOOGLE_CSE_API_KEY`, `GOOGLE_CSE_ID`; 100 free searches a day, then $5 per 1,000 (up to 10,000 a day) |
| `openverse` | [Openverse](https://openverse.org), openly licensed pictures; the author and licence are stored and shown under the picture | nothing |
| `off` | no search | |

**Setting up Google** (once; the values are secrets, so they are only environment variables, in Render too):

1. [Programmable Search Engine](https://programmablesearchengine.google.com): create a search engine, choose **Search the entire web**, and turn **Image search** on. Copy its **Search engine ID** into `GOOGLE_CSE_ID`.
2. [Google Cloud console](https://console.cloud.google.com): create (or pick) a project, enable the **Custom Search API**, create an **API key** (restrict it to that API) and put it in `GOOGLE_CSE_API_KEY`.
3. Restart. A search that hits the daily allowance says so in the page ("used up for today").

**Licence, honestly:** pictures from Google Images belong to whoever made them, and the Custom Search terms do not let results be kept, which is why only the one picture a learner picks is downloaded. Keeping a copy for your own private study is a different matter from publishing it. If Parlavo stops being just for you, use `IMAGE_SEARCH=openverse`.

**What the server protects itself from.** The address of the picture comes from the browser, so `app/services/image_fetch.py` only accepts `http` and `https` on ports 80 and 443, resolves the name first and refuses it if any address is not public (so it cannot be pointed at the server's own network or a cloud metadata address), connects to that checked address, follows redirects by hand and checks each one, reads at most 8 MB, accepts only `image/*` (not SVG), refuses a picture of more than 50 million pixels, and each learner may search or download 40 times an hour. `IMAGE_FETCH_ALLOW_PRIVATE=1` lifts the address check and is for local testing only; `IMAGE_SEARCH=fake` with `IMAGE_SEARCH_FAKE_URLS` offers fixed links for the same purpose.

**Who may give a word a picture:** the learner who made it (and may replace it), and any learner who has a shared word that has none, or whose picture was found by search (by the filler below or by a learner); that one can be replaced (`POST /vocab/{id}/picture`) or removed (`DELETE /vocab/{id}/image`). A picture from an open set (ARASAAC, OpenMoji) cannot be changed. Words say which with `image_auto`.

## Filling pictures automatically

`scripts/fill_images.py` gives the shared words a picture without anybody choosing. It tells things you can photograph from ideas with WordNet, which it downloads to `~/nltk_data` on its first run; without a network it stops and says how to install it. It uses the same settings as the API (`DATABASE_URL`, the four `R2_*` values, `IMAGE_SEARCH`), so run it where those are set: on your own computer, with them in the local settings file next to `.env.example`. Run from `api/`:

```
uv run python -m scripts.fill_images                  # up to 150 words
uv run python -m scripts.fill_images --limit 40
uv run python -m scripts.fill_images --listed-only    # only words some learner has on their list
uv run python -m scripts.fill_images --word penguin
uv run python -m scripts.fill_images --dry-run        # show what it would pick, change nothing
```

What it does, for each shared word that has no picture (words a learner has first, then A1 upwards):

1. Skips it unless it is a noun for a **thing you can photograph**: WordNet's kind for its commonest meaning is animal, food, plant, artifact, body, object or substance (`picture_pick.is_concrete`). Everything else (verbs, adjectives, ideas, acts, people) is passed over and not marked, because a photo search for those finds anything that happens to carry the word. About 1,270 of the 9,800 words qualify.
2. Searches Openverse for the word, 20 results, asking only for licences that allow commercial use (`license_type=commercial`); it then also drops "no derivatives". Only CC0, public domain, BY and BY-SA are kept, so a copy may be kept and shrunk even if the app stops being private.
3. Scores each result: the word in its tags (+4) or title (+3), up to two words of the word's meaning in them (+2 each), a size of at least 500 px (+1), a normal shape (+1), an open licence (+1), minus points for "logo", "poster", "screenshot", "cover"... and a heavy penalty for adult words in the title or tags. A result is used only if it scores at least 5, has the word in its title or tags, and **also shows a telling word of the word's meaning** in its title or tags (that is what gives the race to "sprint" and not the phone company, and drops "whiskey" photos of a cat).
4. Downloads the best one that qualifies (the same safe download as the page's search), shrinks it to a WebP of at most 150 KB, stores it as `words/shared/<name>.webp` and saves its author, licence and source in `image_credit`, which the page shows under the picture.
5. A word with no good match is marked (`image_tried_at`) and tried again only after 90 days. A search that fails is retried once; five failures in a row stop the run. When Openverse's allowance is used up it stops cleanly and does not mark the rest, so the next run carries on where this one stopped.

**Allowance.** Openverse allows 200 searches a day and 20 a minute without a key (the tool waits 3.2 s between searches), so `--limit 150` leaves some for the page's own searches (they share the allowance of the computer or server making them). With a registered Openverse application (`OPENVERSE_CLIENT_ID` and `OPENVERSE_CLIENT_SECRET`, from Openverse's `/v1/auth_tokens/register/`) searches carry a token and get a larger allowance; this has not been tried against the live service. To run it every day on a Mac, a crontab line such as `0 9 * * * cd "$HOME/vs code/English-Teacher/api" && uv run python -m scripts.fill_images --limit 150 >> /tmp/fill_images.log 2>&1` does it while the computer is on.

**How good it is.** Checked by eye on a random sample: of 40 things that qualify, about half got a picture and about 9 in 10 of those were right (the first version, without the meaning check, was right 2 in 3 times; scoring and the meaning check are why). Wrong ones happen (a photo of the wrong sense, a place that shares the word's name): any learner who has the word can replace or remove a found picture on the page (*Find another picture*).


## Payments (PayOS)

One thing is sold (the price is `PRODUCTS` in `app/services/billing.py`, VND): the **monthly plan** (Premium, 30 days). PayOS cannot renew by itself, so each month is a new payment, and paying while Premium is on adds 30 days to its end.

**The free plan's limits** are in `FREE` in `app/services/limits.py`: 5 minutes of speaking, 5 pronunciation tries, 10 assistant messages and 5 new words learned a day (`POST /vocab/{id}/learn`; `GET /vocab/learn` shows a free learner only the words the day still allows, `free_left`, and answers `402 free_limit_newword` once none are left). A free learner who has used them gets `402 free_limit_speak | free_limit_pron | free_limit_assistant | free_limit_newword` (the check is before the feature runs, so nothing is spent), and the page offers Premium; Premium has no limit. A conversation already open is not cut off: the limit stops the next one starting. Speaking time is `daily_activity.seconds`; the other two are counted in `daily_usage` (migration 0034). `GET /billing` carries `limits` (today's use) for a free learner and `null` for Premium.

Set `PAYOS_CLIENT_ID`, `PAYOS_API_KEY` and `PAYOS_CHECKSUM_KEY` (or on the keys page), and `PUBLIC_URL` if the site is not on Render or Railway: the learner comes back to `{PUBLIC_URL}/billing?order=<code>`. In my.payos.vn set the channel's webhook to `{PUBLIC_URL}/api/billing/webhook`; PayOS sends a sample payment to it when it is saved, which is answered 200. On a developer's computer there is no webhook, but the Billing page settles the order itself when the learner comes back (it asks PayOS).

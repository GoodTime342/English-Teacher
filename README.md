# Talkwise

An AI English teacher you speak with one-on-one. Vite + React frontend (`web/`), FastAPI + Postgres app API (`api/`), and a separate Pipecat voice bot (another repo) for the live conversation.

![Dashboard](docs/home.png)

![Chat session with a live correction](docs/chat.png)

![Session summary](docs/summary.png)

The app also runs in Vietnamese (switch on the login screen, in onboarding, or in Settings):

![Login in Vietnamese](docs/login-vi.png)

![Dashboard in Vietnamese](docs/home-vi.png)

On phones and small tablets (up to 860px wide) the sidebar becomes a bottom tab bar and the chat fills the screen, with the goal and target words behind an info button:

<img src="docs/mobile-home.png" alt="Dashboard on a phone" width="260"> <img src="docs/mobile-chat.png" alt="Chat on a phone" width="260">

Settings control the speaking pace, the voice and the daily goal:

![Settings](docs/settings.png)

The scenario list, 20 of them from A1 to C2:

![Scenarios](docs/scenarios.png)

The Progress page with the practice calendar, streaks, XP and badges:

![Progress, streaks and badges](docs/progress.png)

The vocabulary quiz (multiple choice, fill in the blank, and listening) with feedback after each answer, then a score and the words to review:

![Vocabulary quiz](docs/quiz.png)

![Quiz results](docs/quiz-result.png)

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

If the API is not reachable the frontend falls back to a built-in **offline demo** (nothing is saved). With no `VITE_BOT_URL` the voice chat runs in **voice demo mode** (browser speech recognition and TTS, canned teacher replies); turn it off in Settings once the Pipecat bot is configured.

## How the pieces fit

- The frontend identifies the learner with an anonymous device id (header `X-Device-Id`). Real auth comes later.
- **Login is a mock.** The login screen only checks the form (a valid email, a password of 6+ characters) and remembers a name and email in this browser. Nothing is sent to a server, so it protects nothing; it is there so the screen and flow exist before real accounts do. "Continue as guest" skips it.
- **Content.** 20 scenarios (A1 to C2, each with Vietnamese text) and a 25 question placement test (five per level, A1 to C1) that places the learner at the last level they pass with 60% right. All of it is plain data in `api/app/seed_data.py`, checked by `api/tests/test_content.py`; see "Content" in `api/README.md` for how to add more.
- **Streaks, XP and badges.** The Progress page has a practice calendar for the last 12 weeks (one square per day, shaded by minutes spoken, weeks Monday to Sunday with the newest on the right), the current and longest streak, XP (2 per minute spoken, 20 per finished conversation), and 11 badges with a progress bar on the locked ones. Finishing a conversation announces any badge it earned on the summary screen. Badges are stored once earned, so they cannot be lost. The calendar layout is pure code in `web/src/calendarLayout.ts` with tests; the rules are in `api/app/services/badges.py`. The offline demo has its own in-memory version.
- **Vocabulary quiz.** The Vocabulary page has a Flashcards / Quiz switch. A quiz is up to 10 questions on the learner's own words, one per word and a balanced mix of three kinds: pick the meaning, type the word missing from its example sentence (the sentence form or the base word is accepted), and listen and pick the word (read aloud at the learner's pace and voice). Every answer is also a spaced-repetition review through the existing endpoint: a right answer counts as "good", a wrong one resets the word and brings it back in about 10 minutes, and both count toward the daily review goal. A quiz is offered once four different words have a definition. Questions are built in the browser by `web/src/quizEngine.ts` (pure functions with tests), so no new API is needed.
- **Your words.** The Vocabulary page has a third tab, *My words*: every word on the learner's list with its part of speech, level, meaning and example, alphabetical, with a search box and an *Added by me* filter. *Add words* opens a panel with two ways to add, both private to the learner (`vocab_words.user_id`, so two learners can add the same spelling with different meanings). **One word**: the word, its part of speech (noun, verb, adjective, adverb, pronoun, preposition, conjunction, determiner, interjection, phrase) and level (A1 to C2, starting on the learner's own) are required; the meaning and an example are optional. **From a file**: a CSV (comma, semicolon or tab separated) or JSON file with `word`, `pos` and `level` columns and optional `definition`, `example` and `image`; common header names work too (`term`, `type`, `cefr`, `meaning`, `sentence`) and so do `adj.`, `n` or `b2`. The page reads the file, shows how many rows look good and what is wrong with the others, then imports the good ones; the API reports anything it skips and why. A template CSV can be downloaded from the panel. A word is the same as another when the spelling and part of speech match ("book" the noun and "book" the verb are two words); one the shared list already has is added to the learner's review instead of being copied, and one already on their list is skipped. Up to 300 own words per learner and 300 rows per file. The rules are in `web/src/wordForm.ts` (checked in the browser) and `api/app/routers/vocab.py` (the ones that count); the file reader is `web/src/wordImport.ts`. Words with a meaning also appear in the vocabulary quiz. Screenshots: `docs/addword-desktop.png`, `docs/import-desktop.png`, `docs/wordlist-dark-vi.png`, `docs/import-phone.png`.
- **Pictures for words.** A word the learner added can have a picture: chosen when adding it, or later from *My words* (change or remove), and shown on the flashcard and in the list. A word imported from a file can link to one with an `image` column (an `https://` link). The page shrinks the picture to at most 480 px and about 30 KB (WebP, or JPEG) before sending it, and sends it straight to a Cloudflare R2 bucket with a short lived signed link, so it never passes through the API (and the free Render instance). The database keeps only a name such as `words/<learner id>/<random>.webp` (`vocab_words.image_key`), so pictures use none of Neon's 1 GB. A learner can only attach pictures from their own folder, the API checks the stored file's type and size before accepting it (150 KB at most; PNG, JPEG or WebP), and removing a word or replacing a picture deletes the old file. Pictures are off until the bucket is set up (see "Pictures" in `api/README.md`); the page then hides every picture control. `IMAGE_STORAGE=memory` keeps pictures in the API process, to try the feature locally without Cloudflare. The shrinking is `web/src/image.ts`, the storage is `api/app/services/storage.py`. Not done: the vocabulary quiz does not show pictures.
- **Pictures for the shared words.** About 3,100 of the 9,800 shared words (roughly half of A1 to B1) can show a picture on the flashcard and in *My words*, taken from two open sets and matched on spelling and part of speech: **ARASAAC** pictograms (3,130 words; author Sergio Palao, Government of Aragon, licence **CC BY-NC-SA 4.0, non-commercial use only**) and **OpenMoji** emoji (320 nouns that exactly match an emoji's name; CC BY-SA 4.0). They are links (`vocab_words.image_url`), not files, so nothing is stored or uploaded. **They are off until you turn them on** by setting `WORD_IMAGE_SETS` (for example `arasaac,openmoji`; the first listed set wins) on the server, because the ARASAAC licence forbids commercial use: only enable it if Talkwise is non-commercial, otherwise use `openmoji` alone or ask ARASAAC for permission. The container applies the setting on every start (`api/scripts/import_images.py`), and emptying it removes the pictures again; it never replaces a word's own picture. The page shows the credit line both licences require under the vocabulary. Which word gets which picture is `api/data/word_images.csv`, built from the sets' own data by `api/scripts/build_word_images.py` (rerun it when the sets or word list change); words whose automatic picture was wrong are listed in `api/data/word_images_exclude.txt`. The automatic matching is about 85 to 90% right by eye on a random sample; a few words with several meanings get a picture for one of them.
- **App dictionary and your own dictionary.** Two separate things. The **app dictionary** is the shared word list (about 9,900 words): the same for everyone, read-only, never changed by a learner. A learner's **own dictionary** is their list: the words they added from the app dictionary, plus words they made up themselves. Typing in the add form searches the app dictionary as you go: type `ru` and it suggests `rude`, `rule`, `run`, `runner`, `running`... (words that start with what you typed, the exact word first, then the common ones); picking one puts it on your own list, and arrow keys, Enter and Escape work. The **Dictionary** tab on the Vocabulary page is the same search as a full page, with the meaning, example and picture of each word and an *Add to my words* button (or *In my words* when you already have it). A word that is not in the app dictionary can be added as your own word from there. Adding does not copy the word: your list points at the dictionary's word, so it keeps its picture and meaning, and removing is only for words you made yourself. Words you made never appear in the app dictionary, for you or anyone else. The search is `GET /vocab/dictionary` and the add is `POST /vocab/dictionary/{id}`; the typing behaviour is `web/src/useDictionary.ts` and `web/src/dictionary.ts`.
- **Finding a picture on the web.** A word with no picture gets a *Find a picture* button (on the flashcard and in *My words*): it opens a dialog with a handful of pictures found on the web for the word (the search starts from the word plus the first telling words of its meaning, so "sprint" finds the race; you can type your own search), you click the one that shows the word best, and the server downloads it, shrinks it to a small WebP, keeps it in the Cloudflare R2 bucket and attaches it to the word. Pictures that cannot be shown are left out of the choices. The add form has a box, ticked by default, that does the same without asking: it takes the first search result that downloads. The search is **Google Images** (Google's Custom Search API; needs `GOOGLE_CSE_API_KEY` and `GOOGLE_CSE_ID`, 100 free searches a day) when those are set, otherwise **Openverse** (openly licensed pictures, no key, and the author and licence are saved and shown under the picture); `IMAGE_SEARCH=off` turns it off. It needs the R2 bucket from "Pictures for words". A picture found for a shared word stays for everybody, and any learner who has the word can replace it (*Find another picture*) or remove it, so a wrong one can be fixed; a picture from an open set (ARASAAC, OpenMoji) cannot be changed; a word you made can be given another one. Only the picture you pick is downloaded and kept; the address is checked first (only http and https, no address on the server's own network, size and type limited), and each learner may search 40 times an hour. **Licence:** pictures from Google Images belong to whoever made them. Keeping a copy for your own private study is one thing; if Talkwise ever becomes public, set `IMAGE_SEARCH=openverse`. Setup is in "Finding pictures on the web" in `api/README.md`.
- **Hear a word in a British or American voice.** Every word in *My words* and in the *Dictionary* tab has two small buttons, **UK** and **US**, that read the word aloud in an English (en-GB) or American (en-US) voice, at the learner's speaking pace. The voices are the ones built into the device and browser (the same as Settings, Voice), so they work offline and cost nothing; the choice among a device's voices prefers the learner's own pick when it is of that accent, then a voice installed on the device, then the browser's default. A button is switched off, with a tooltip saying why, when the device has no voice of that accent (most phones and computers have both). It is `web/src/PronounceButtons.tsx` and `pickVoice` in `web/src/speech.ts` (tested in `speech.test.ts`). Not done: real recordings (a dictionary service has them for many words) and the phonetic spelling, which the shared list does not have for most words.
- **Filling pictures automatically.** `uv run python -m scripts.fill_images` (in `api/`) gives the shared words a picture without anybody choosing, from Openverse, and keeps it in the R2 bucket (as `words/shared/<name>.webp`, with the author and licence saved and shown under the picture). It does only **nouns for things you can photograph** (animals, food, plants, objects, parts of the body, going by WordNet's kind for the word's commonest meaning), because for a verb or an idea a photo search finds anything that happens to carry the word; about 1,270 of the shared words are such nouns. For each it searches for the word (asking only for licences that allow keeping a copy: CC0, public domain, BY, BY-SA), scores the results by how well their title and tags say the word and the meaning, and keeps the best one that is good enough and downloads. A word with no good match is left alone and tried again after 90 days: no picture is better than a wrong one. Words some learner has go first, then the easy levels. It stops cleanly when Openverse's allowance (200 searches a day without a key, 20 a minute) is used up and carries on at the next run, so `--limit 150` a day fills them in about nine days; `--dry-run` shows the picks without changing anything, `--word penguin` does one word. Checked by eye on 40 random things: about 9 in 10 of the pictures it chose were right and about half the words got one; a wrong one can be replaced or removed in the page (*Find another picture*). It runs on your own computer, with the same settings as the API (see "Filling pictures automatically" in `api/README.md`).
- **Three round buttons at the bottom right.** On every screen except the chat and the first-time setup (and above the tab bar on phones): from the top, **a chatbot** (not built yet: it opens a small note, "This feature is under development"), **today's vocabulary goal with a flame** and **add a new word**. The flame button has a ring that fills as you review the day's words (5 a day, the same count as the home page's review goal; a word counts once a day, the first time it is reviewed, in flashcards or the quiz) and a number for the **vocabulary streak**: the days in a row on which the goal was reached. Open it to see today's count, the last seven days with a flame on each day the goal was reached, the longest streak, a line saying what is left to do ("Review 2 more words today to keep your streak"; a streak that has not been kept up today is still alive until the day ends, then it is gone) and a *Review now* button. The add button opens the add-a-word form (one word or a file) in a window over whatever you are doing; the list behind it updates by itself. The buttons follow changes made anywhere (`VOCAB_CHANGED` in `web/src/backend.ts`). `GET /vocab/progress` and `daily_activity.reviews` (migration 0008) back it; days are UTC like the speaking streak. Not done: the chatbot itself. The streak counts from now on: reviews made before this feature are not in it. It is `web/src/QuickActions.tsx`.
- **Settings that act.** *Speaking pace* (Slow 0.75x, Normal, Fast 1.25x) sets how fast everything read aloud is spoken (vocabulary pronunciation, the practice call) and is sent to the Pipecat bot as `pace`. *Voice* lists the English voices installed on the device, with a preview; it is remembered on this device only because voices differ per device. *Daily goal* (5 to 30 minutes) is saved on the API and drives the progress card on the home screen. Changes show at once and roll back if the API refuses them.
- **Dark mode.** Settings has an Appearance switch: Light, Dark or System (the default, which follows the device live). The choice is remembered on this device (`talkwise.theme`). A small script in `web/index.html` sets `data-theme` on `<html>` before the first paint so dark visitors never see a cream flash, and the browser chrome colour (`theme-color`) follows. The dark palette is in `web/src/theme-dark.css`; text pairs are at least 4.5:1. The pure logic is `web/src/theme.ts` (with tests), applied by `ThemeProvider.tsx`. Screenshots: `docs/dark-*.png`.
- **Mobile layout.** One breakpoint at 860px (in `web/src/App.css`): fixed bottom tab bar, tap targets of at least 44px, 16px inputs so iPhones do not zoom on focus, and a full-screen chat that hides the tab bar. Safe-area insets are respected (`viewport-fit=cover`). Desktop is unchanged.
- **Vietnamese UI.** `web/src/i18n.tsx` holds every English string and its Vietnamese translation (a missing one fails the build). The language comes from the device (choice, else the browser language) and is copied to the API as the `ui_lang` setting, so the session analysis (headline, explanations) is written in Vietnamese too. Scenario titles, descriptions and goals have Vietnamese text, which the API sends with each scenario (`i18n.vi`); the English practice lines (the teacher's opener, target words, placement questions, definitions) stay English because that is what is being learned. Vietnamese pages use Fraunces and Be Vietnam Pro, because the design's own fonts have no Vietnamese letters.
- A chat starts a session (`POST /api/sessions`), talks to the Pipecat bot over WebRTC, and on **End session** posts the transcript (`POST /api/sessions/{id}/complete`). The API analyses it (Claude, or heuristics without a key) and updates score, level, streak and the vocabulary queue.
- The Pipecat bot gets a scenario's opener, goal, targets and level from the public `GET /api/scenarios/{id}`.
- Full endpoint list, progress rules and importers are in [api/README.md](api/README.md).

## Layout

- `web/src/backend.ts` is the typed API client plus the offline fallback; `voice.ts` is the Pipecat client (and a mock)
- `web/src/Chat.tsx`, `Screens.tsx`, `Onboarding.tsx`, `App.tsx` are the UI; `organic.css` is the design system
- `api/app/` is the FastAPI app (`routers/`, `services/` for the rules, `models.py`); `api/alembic/` has migrations; `api/scripts/` has the seed and importers
- `render.yaml` and the root `Dockerfile` are ready for Render

## Versioning

The app shows its version in small type next to the logo (and at the bottom of Settings, since phones hide the logo): `v0.<n>` where **n is the number of the pull request that ships the change**. PR #4 is `v0.4`. The single source is `web/src/version.ts`; every PR sets it to its own number before it is opened, and `npm test` checks the format. If GitHub assigns a different number than expected, update the file to match.

## Deploy on Render

`render.yaml` defines one Docker service, `talkwise`. The root `Dockerfile` builds the Vite app and bakes it into the FastAPI image, so the page and `/api` share one origin (no CORS, no second service).

1. In Render choose **New → Blueprint**, pick this repo and the branch you want (`dev` or `main`), and apply `render.yaml`.
2. Set `DATABASE_URL` (the Neon connection string). `ANTHROPIC_API_KEY` is optional.
3. Open the service URL. The container runs the migrations and seed on every start. Import the vocabulary once from your machine: `cd api && uv run python -m scripts.import_vocab` (it uses the `DATABASE_URL` in `api/.env`).

A **502** from Render means the container is not answering: check the service **Logs**. The usual causes are a missing or wrong `DATABASE_URL`, or the free instance still waking up (wait about a minute).

## Open items

- Pipecat contract: connect endpoint and transport (SmallWebRTC assumed), request fields (`level`, `scenario`, `ui_lang` of `en` or `vi` so the bot can give hints in Vietnamese, and `pace` of `slow`, `normal` or `fast`), and text input for typed messages
- Scenarios made by the DailyDialog importer have no Vietnamese text yet and show in English (the importer could draft it)
- The offline demo still has only 4 placement questions and 6 scenarios
- Real auth, and timezone-aware streaks (days are UTC today)
- Scenarios and vocabulary beyond the seed need the importers run against the real database

# API tests

`uv run pytest` runs them all; `uv run pytest tests/vocab` runs one folder. `conftest.py` here gives every test a fresh database and a
`client` (the app, as one browser). A test may borrow helpers or fixtures from another test file: import them as `from tests.<folder>.<file> import ...`.

| Folder | What it covers |
|---|---|
| `auth/` | email and password accounts, confirming an address, resetting a password, Google sign-in |
| `admin/` | the admin pages: feedback, accounts, the keys page (/env) |
| `vocab/` | the word list, the dictionary, adding words, reviews (SRS), word sets, the vocabulary test, word levels and meanings |
| `pictures/` | word pictures: upload, web search, the background picture finder, the open picture sets |
| `progress/` | XP, streaks, badges, the learning path, the app's day (clock), the arena |
| `assistant/` | the AI teacher, its history, speech, pronunciation, OpenRouter and English Tutor |
| `news/` | news reading and translation |
| `general/` | the API as a whole, content checks, hosting, the frontend's pages, profile, mascot, fixes from reviews |

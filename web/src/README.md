# web/src

The app is grouped by feature. A file used by several features lives in `ui/` (screen parts) or `audio/` (voice in and out); the few
files the whole app shares stay here at the top.

| Folder | What is in it |
|---|---|
| (top) | `main.tsx` and `App.tsx`, the styles, `types.ts`, `backend.ts` (every call to the API), `config.ts`, `data.ts` (offline content), `i18n.ts` and `locales/` (the English and Vietnamese texts), `version.ts` |
| `shell/` | what is around every page: the top bar, the menu and page addresses (`navGroups`, `route`), the bell, the quick buttons, feedback, the pages loaded on demand, `Screens.tsx` (home, settings and the smaller pages) |
| `ui/` | shared parts: modal, loading state, buttons and controls, the theme, credits, the logo |
| `audio/` | speech out (`speech`, `voice`), recording (`useRecorder`, `wav`), live transcription, the karaoke text |
| `auth/` | sign-in and sign-up, Google, email confirmation |
| `onboarding/` | the landing page, onboarding, the guided tour |
| `vocab/` | the word list, the dictionary, adding and importing words, learning and reviews (SRS), word sets, the vocabulary test, look-up |
| `pictures/` | word pictures: upload, web search, the picture finder |
| `chat/` | the AI teacher chat, the assistant, Emma, the teachers |
| `pronunciation/` | pronunciation practice, shadowing, the coach |
| `news/` | the news pages and the reader |
| `progress/` | achievements, the learning path, goals, level up |
| `arena/` | friends, leaderboard, duels |
| `profile/` | the profile card, avatar, the study buddy (mascot) |
| `admin/` | the admin pages |

A pure function sits next to its test (`x.ts` and `x.test.ts`); `npm test` runs every `*.test.ts` under `src/`.

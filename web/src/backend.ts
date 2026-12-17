import { OFFLINE_DICTIONARY, OFFLINE_QUESTIONS, OFFLINE_SCENARIOS, OFFLINE_VOCAB } from './data'
import type { BillingInfo, BillingOrderState, AgeBand, ArenaDuel, ArenaInbox, ArenaInfo, ArenaPerson, BoardBy, BoardInfo, DuelAnswerResult, DuelStep, AdminFeedbackPage, AdminKeys, AdminKeysSaved, AdminLogPage, AdminOrder, AdminOrderPage, AdminOrderStatus, AdminOverview, AdminArticle, AdminArticlePage, AdminPersonaInput, AdminPersonaProfile, AdminQuestion, AdminQuestionInput, AdminWord, AdminWordInput, AdminWordPage, AdminScenario, AdminScenarioInput, AdminTeacherVoice, AdminTeacherVoices, AdminUserRow, FeedbackCategory, FeedbackStatus, Achievements, AssistantChat, AssistantChatSummary, LearningPath, Analysis, ChatMsg, Dashboard, PastSession, SessionRecord, EnglishTutorConn, DictionaryPage, ImportReport, FindPicturesStatus, LlmStatus, NewsArticle, NewsList, NewsQuery, NewsTopic, PronProgress, PronResult, PronSound, PronWord, PackCard, PackSummary, PackWord, PictureProgress, Level, PictureCandidate, PictureSource, NewWord, PlacementResult, Progress, VocabTestDone, VocabTestInfo, Question, Scenario, SessionResult, Teacher, User, VocabList, VocabProgress, VocabSchedule, VocabWord } from './types'
import { LEVELS } from './types'
import { isVietnamese, normalizeQuery } from './vocab/dictionary'
import { scriptedAssistant, scriptedReply } from './chat/chatReply'
import { isLearned, outcome, type Grade } from './vocab/srs'
import { offlinePath } from './progress/pathPlan'
import type { TestAnswer, TestWord } from './vocab/vocabTest'
import { textFor, type AddChoice } from './vocab/addChoice'
import { senses as splitSenses } from './vocab/dictionary'
import { toBase64 } from './audio/wav'
import { apiErrorCode, cleanRow } from './vocab/wordForm'
import { withReadCache } from './ui/readCache'

const REVIEW_GOAL = 5 // words a day, as the API's REVIEW_TARGET

/** Everything the UI needs from the server. Two implementations: the real API and an in-memory offline demo. */
export interface Backend {
  readonly offline: boolean
  me(): Promise<User>
  updateMe(patch: { name?: string; goal?: string; age_band?: AgeBand; settings?: Partial<User['settings']> }): Promise<User>
  /** Send a (cropped, shrunk) profile picture to storage; returns the key to give setAvatar. */
  uploadAvatar(image: Blob): Promise<string>
  /** Use an uploaded picture as the profile picture, or none (null). */
  setAvatar(imageKey: string | null): Promise<User>
  /** Send a note from the flag button; the pictures are uploaded first (already shrunk). */
  sendFeedback(note: { category: FeedbackCategory; message: string; images: Blob[]; page: string; version: string }): Promise<void>
  /** The admin pages (a 403 for anybody else). */
  adminOverview(): Promise<AdminOverview>
  adminUsers(offset?: number, q?: string): Promise<{ total: number; items: AdminUserRow[] }>
  adminEditUser(id: string, patch: { name?: string; level?: string; disabled?: boolean }): Promise<AdminUserRow>
  adminDeleteUser(id: string, confirm: string): Promise<void>
  /** Days of the monthly plan given without a payment, and the plan ended now. */
  adminGivePremium(id: string, days: number): Promise<AdminUserRow>
  adminTakePremium(id: string): Promise<AdminUserRow>
  adminScenarios(): Promise<AdminScenario[]>
  adminAddScenario(body: AdminScenarioInput): Promise<AdminScenario>
  adminEditScenario(id: string, body: AdminScenarioInput): Promise<AdminScenario>
  adminShowScenario(id: string, active: boolean): Promise<AdminScenario>
  adminDeleteScenario(id: string): Promise<void>
  adminWords(offset?: number, q?: string, level?: string): Promise<AdminWordPage>
  adminAddWord(body: AdminWordInput): Promise<AdminWord>
  adminEditWord(id: number, body: AdminWordInput): Promise<AdminWord>
  adminDeleteWord(id: number): Promise<void>
  adminQuestions(): Promise<AdminQuestion[]>
  adminAddQuestion(body: AdminQuestionInput): Promise<AdminQuestion>
  adminEditQuestion(id: number, body: AdminQuestionInput): Promise<AdminQuestion>
  adminShowQuestion(id: number, active: boolean): Promise<AdminQuestion>
  adminDeleteQuestion(id: number): Promise<void>
  adminPersonas(): Promise<AdminPersonaProfile[]>
  adminAddPersona(body: AdminPersonaInput): Promise<AdminPersonaProfile>
  adminEditPersona(id: string, body: AdminPersonaInput): Promise<AdminPersonaProfile>
  adminPublishPersona(id: string, published: boolean): Promise<AdminPersonaProfile>
  adminDeletePersona(id: string): Promise<void>
  adminNews(show: 'all' | 'shown' | 'hidden', offset?: number, q?: string): Promise<AdminArticlePage>
  adminHideArticle(id: number, hidden: boolean): Promise<AdminArticle>
  adminOrders(status: AdminOrderStatus | 'all', offset?: number, q?: string): Promise<AdminOrderPage>
  /** Asks PayOS what happened to an order and settles it; `payos` is what it said. */
  adminCheckOrder(code: string): Promise<{ order: AdminOrder; payos: string }>
  adminLog(offset?: number, limit?: number): Promise<AdminLogPage>
  /** The API keys page (/env): values are only ever sent to the server, never back. */
  adminKeys(): Promise<AdminKeys>
  adminSaveKeys(values: Record<string, string>): Promise<AdminKeysSaved>
  adminClearKey(name: string): Promise<AdminKeysSaved>
  /** One saved value, shown to the admin who asks (logged, limited). Only values saved on the page, never ones that come from Render. */
  adminRevealKey(name: string): Promise<{ name: string; value: string }>
  /** Ask Render to redeploy now (a deploy hook), without saving anything. */
  adminRedeploy(): Promise<{ deploy: AdminKeysSaved['deploy'] }>
  /** The teachers' voices: the list, uploading a reference clip (with the words said in it, optional), removing it, the clip itself, and a
   *  sentence read in the cloned voice (rejects with the reason's code, e.g. `502 {"detail":"unreachable"}` while the service sleeps). */
  adminTeacherVoices(): Promise<AdminTeacherVoices>
  adminSetTeacherVoice(id: string, clip: Blob, text: string): Promise<AdminTeacherVoice>
  adminClearTeacherVoice(id: string): Promise<AdminTeacherVoice>
  adminTeacherClip(id: string): Promise<Blob>
  adminTryTeacherVoice(id: string, text?: string): Promise<Blob>
  /** Credits and the monthly plan, paid through PayOS: the price list with the learner's balance, starting a payment (the page then goes to `checkout_url`), and one order's state (asks PayOS, so a paid order is settled when the learner comes back). */
  billing(): Promise<BillingInfo>
  checkout(product: string): Promise<{ checkout_url: string }>
  billingOrder(code: number, cancelled?: boolean): Promise<BillingOrderState>
  adminFeedback(status: FeedbackStatus | 'all', offset?: number): Promise<AdminFeedbackPage>
  adminSetFeedback(id: number, status: FeedbackStatus): Promise<void>
  adminDeleteFeedback(id: number): Promise<void>
  placementQuestions(): Promise<Question[]>
  submitPlacement(answers: { question_id: number; choice: number }[]): Promise<PlacementResult>
  scenarios(): Promise<Scenario[]>
  dashboard(): Promise<Dashboard>
  /** Open a practice chat. `english_tutor`: the AI teacher service holds this chat, and the page streams the teacher from it. */
  startSession(scenarioId: string, personaId?: string): Promise<{ id: string; english_tutor?: EnglishTutorConn }>
  /** The teachers to pick from for a practice chat; empty when there is nothing to pick (the legacy teacher, or offline). */
  teachers(): Promise<Teacher[]>
  /** A fresh token for an AI-teacher chat that is still open. */
  tutorToken(sessionId: string): Promise<EnglishTutorConn>
  completeSession(id: string, messages: ChatMsg[], seconds: number): Promise<SessionResult>
  /** The unfinished chat of a scenario, to carry on where the learner left off (null: none). */
  activeSession(scenarioId: string): Promise<SessionRecord | null>
  /** Keep the chat so far after each turn, so leaving the page loses nothing. */
  saveDraft(id: string, messages: ChatMsg[], seconds: number): Promise<void>
  /** "Start over": set the unfinished chat aside; the next one starts from the beginning. */
  discardSession(id: string): Promise<void>
  /** The finished chats, newest first (those of one scenario when given), and one of them with every line said. */
  pastSessions(scenarioId?: string): Promise<PastSession[]>
  sessionDetail(id: string): Promise<SessionRecord>
  /** The learner's "find pictures for my words" run: its state. */
  findPicturesStatus(): Promise<FindPicturesStatus>
  /** Start a run (up to 20 words, in the background on the server). */
  findPictures(): Promise<FindPicturesStatus>
  /** Bilingual reading: the topics to choose from, the articles (newest first), one article, and starting its Vietnamese translation. */
  newsTopics(): Promise<NewsTopic[]>
  /** The topics the learner keeps opening and has not chosen yet (the news page suggests adding them). */
  newsLiked(): Promise<{ id: string; opens: number }[]>
  news(q: NewsQuery): Promise<NewsList>
  newsArticle(id: number): Promise<NewsArticle>
  newsTranslate(id: number): Promise<{ translating: boolean; done: boolean }>
  /** The pronunciation coach: the sounds of English, the hard words, the IPA of a text or of words, scoring a recording (WAV bytes) and the learner's progress. */
  pronSounds(): Promise<PronSound[]>
  pronWords(): Promise<PronWord[]>
  pronIpa(words: string[]): Promise<Record<string, string | null>>
  pronAssess(target: string, wav: Uint8Array): Promise<PronResult>
  pronProgress(): Promise<PronProgress>
  /** Whether the language model is set up and working (the light next to the version). */
  llmStatus(): Promise<LlmStatus>
  /** The chatbot assistant's answer to the conversation so far (the learner's newest line last). */
  /** `chatId` names the saved conversation this belongs to (none starts a new one); the answer says which one it was saved in. */
  assistantReply(turns: { who: 'me' | 'ai'; text: string }[], chatId?: string | null): Promise<{ reply: string; source: 'llm' | 'scripted'; chat_id: string }>
  /** The answer read aloud by the hosted voice, as audio (rejects with `voice_not_set_up` when the server has none). */
  assistantSpeech(text: string): Promise<Blob>
  /** A teacher's line read aloud by the voice-cloning service, in their voice (a WAV); fails when there is no voice or it does not answer. */
  teacherSpeech(teacherId: string, text: string): Promise<Blob>
  /** Which of the four voices (`female-us`, `female-uk`, `male-us`, `male-uk`) the server's hosted voice can read; all false when it has none. */
  speechVoices(): Promise<Record<string, boolean>>
  /** A word or short phrase read by the hosted voice, as audio (rejects when that voice is not set up). */
  wordSpeech(text: string, gender: string, accent: string): Promise<Blob>
  /** The assistant conversations kept for the learner (all of them), one conversation, and deleting one. */
  /** Keep a spoken conversation with the buddy (both sides) among the saved conversations. */
  saveTalk(turns: { who: 'me' | 'ai'; text: string }[]): Promise<void>
  assistantChats(): Promise<AssistantChatSummary[]>
  assistantChat(id: string): Promise<AssistantChat>
  deleteAssistantChat(id: string): Promise<void>
  /** The teacher's next line, given the conversation so far (the learner's newest line last). `source` says whether the language model or the scripted teacher wrote it. */
  teacherReply(sessionId: string, scenario: Scenario, messages: ChatMsg[]): Promise<{ reply: string; source: 'llm' | 'scripted' }>
  vocab(): Promise<VocabList>
  reviewWord(id: number, grade: Grade): Promise<VocabWord>
  /** The new words waiting for the learning step (`total` of them, the first `limit` sent), and finishing a word's learning step (`known`: "I already know it"). */
  learnQueue(limit: number): Promise<{ total: number; words: VocabWord[] }>
  learnWord(id: number, known: boolean): Promise<VocabWord>
  /** The six memory levels with how many words are on each, and what comes due in the next days. */
  vocabSchedule(): Promise<VocabSchedule>
  /** The learner's learning path with today's tasks (null when they have not made one), making or remaking it, and removing it. */
  learningPath(): Promise<{ path: LearningPath | null }>
  makePath(target: Level, minutes: number): Promise<{ path: LearningPath | null }>
  removePath(): Promise<void>
  /** The vocabulary-size test: earlier results, the first list of words, the second list (around the rough size from the first), and the result. */
  vocabTestInfo(): Promise<VocabTestInfo>
  /** `quick`: the short test, fewer words in each step and a rougher result. */
  vocabTestStart(quick: boolean): Promise<{ words: TestWord[] }>
  vocabTestNext(answers: TestAnswer[], quick: boolean): Promise<{ rough: number; words: TestWord[] }>
  vocabTestFinish(answers: TestAnswer[], quick: boolean): Promise<VocabTestDone>
  /** Today's word reviews against the daily goal, and the vocabulary streak. */
  vocabProgress(): Promise<VocabProgress>
  addWords(words: string[]): Promise<void>
  /** The word sets, with the learner's progress in each. */
  packs(): Promise<PackSummary[]>
  /** A set and its next word. */
  pack(id: string): Promise<PackCard>
  /** Put the word in the learner's list; answers with the next word of the set. */
  packAdd(pack: string, wordId: number): Promise<PackCard>
  /** The learner knows the word already: not put in the list, not offered again; answers with the next word. */
  packKnown(pack: string, wordId: number): Promise<PackCard>
  /** Undo "known": the word is offered again. */
  packUnknown(pack: string, wordId: number): Promise<PackCard>
  /** The whole set, each word with where the learner stands. */
  packWords(id: string): Promise<PackWord[]>
  /** How many of the words added lately have a picture. */
  vocabPictures(): Promise<PictureProgress>
  /** Search the app dictionary (the shared list) for words that start with `q`. No `q`: just its size. */
  /** Search the dictionary. With `byWord`, `total`, `limit` and `offset` count words and `items` holds every entry (part of speech) of those words. */
  searchDictionary(q: string, limit: number, offset: number, byWord?: boolean): Promise<DictionaryPage>
  /** Put a word of the app dictionary into the learner's own list. */
  /** For a word the dictionary does not have: its part of speech, a Vietnamese meaning and an example, written by the AI (empty where it did not know). */
  suggestWord(word: string): Promise<{ pos: string; meaning: string; example: string; ipa: string }>
  /** Put a dictionary word on the learner's list: all its meanings, or what they chose (the meanings kept and their wording of the definition and the example). */
  addDictionaryWord(id: number, choice?: AddChoice): Promise<{ word: VocabWord; already: boolean; mine?: { senses: number[] | null; definition: string | null; example: string | null; pos?: string | null; level?: string | null; image?: string | null; image_credit?: string | null } }>
  /** Pictures from the web to choose from for a dictionary word the learner is about to add (nothing is kept until they add it). */
  dictionaryPictures(id: number, q: string): Promise<{ query: string; provider: string; sources?: PictureSource[]; items: PictureCandidate[] }>
  createWord(input: NewWord): Promise<{ word: VocabWord; existing: boolean }>
  importWords(rows: Record<string, unknown>[]): Promise<ImportReport>
  /** Send a (shrunk) picture to storage; returns the key to give createWord or setWordImage. */
  uploadImage(image: Blob): Promise<string>
  setWordImage(id: number, imageKey: string | null): Promise<VocabWord>
  /** Pictures found on the web for a word (an empty `q` searches for the word and the first words of its meaning). */
  pictureCandidates(id: number, q: string): Promise<{ query: string; provider: string; sources?: PictureSource[]; items: PictureCandidate[] }>
  /** The learner picked one: the server downloads, shrinks and keeps it. */
  choosePicture(id: number, picked: { url: string; credit?: string | null }): Promise<VocabWord>
  /** The same without choosing: the first result that works. */
  autoPicture(id: number): Promise<VocabWord>
  deleteWord(id: number): Promise<void>
  /** Take many words off the list at once; resolves with how many went. */
  deleteWords(ids: number[]): Promise<number>
  progress(): Promise<Progress>
  achievements(): Promise<Achievements>
  /** The arena (friends, the leaderboard, duels). Not in the offline demo: it needs other learners. */
  arena(): Promise<ArenaInfo>
  arenaInbox(): Promise<ArenaInbox>
  arenaNewCode(): Promise<{ code: string }>
  addFriend(code: string): Promise<{ status: 'sent' | 'accepted'; friend: ArenaPerson }>
  acceptFriend(friendship: number): Promise<unknown>
  removeFriend(friendship: number): Promise<unknown>
  board(by: BoardBy): Promise<BoardInfo>
  challenge(friendId: string, source: string): Promise<ArenaDuel>
  duel(id: number): Promise<ArenaDuel>
  duelNext(id: number): Promise<DuelStep>
  duelAnswer(id: number, index: number, choice: number | null): Promise<DuelAnswerResult>
  declineDuel(id: number): Promise<unknown>
}

const toApiMessages = (msgs: ChatMsg[]) => msgs.map((m) => ({ role: m.who === 'me' ? 'user' : 'assistant', text: m.text, fix: m.fix ?? null }))

export function deviceId(): string {
  try {
    let id = localStorage.getItem('talkwise.device')
    if (!id) {
      id = crypto.randomUUID()
      localStorage.setItem('talkwise.device', id)
    }
    return id
  } catch {
    return (memoryId ??= crypto.randomUUID())
  }
}
let memoryId: string | undefined

export const BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? '/api'

/** Fired when the server says the free plan's limit for today is used (402 free_limit_<kind>); billing/FreeLimitNotice listens. */
export const FREE_LIMIT_EVENT = 'parlavo:free-limit'

async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const r = await fetch(BASE + path, {
    method: init.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', 'X-Device-Id': deviceId() },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    credentials: 'include',
  })
  if (!r.ok) {
    const text = (await r.text()).slice(0, 200)
    const free = r.status === 402 ? (/free_limit_(speak|pron|assistant|newword)/.exec(text) ?? (text.includes('premium_required_look') ? [0, 'look'] : null)) : null
    if (free) window.dispatchEvent(new CustomEvent(FREE_LIMIT_EVENT, { detail: free[1] })) // the page offers Premium whichever screen asked
    throw new Error(`${r.status} ${text}`)
  }
  if (r.status === 204) return undefined as T
  return (await r.json()) as T
}

export const apiBackend: Backend = {
  offline: false,
  me: () => call('/users/me'),
  updateMe: (patch) => call('/users/me', { method: 'PATCH', body: patch }),
  uploadAvatar: async (image) => {
    const r = await call<{ image_key: string; url: string; headers: Record<string, string> }>('/users/me/avatar/upload', { method: 'POST', body: { content_type: image.type, size: image.size } })
    const put = await fetch(r.url, { method: 'PUT', headers: r.headers, body: image }) // straight to the bucket, like word pictures
    if (!put.ok) throw new Error(`${put.status} {"detail":"upload_failed"}`)
    return r.image_key
  },
  setAvatar: (imageKey) => (imageKey === null ? call('/users/me/avatar', { method: 'DELETE' }) : call('/users/me/avatar', { method: 'PUT', body: { image_key: imageKey } })),
  sendFeedback: async (note) => {
    const keys: string[] = []
    for (const image of note.images) {
      const r = await call<{ image_key: string; url: string; headers: Record<string, string> }>('/feedback/upload', { method: 'POST', body: { content_type: image.type, size: image.size } })
      const put = await fetch(r.url, { method: 'PUT', headers: r.headers, body: image })
      if (!put.ok) throw new Error(`${put.status} {"detail":"upload_failed"}`)
      keys.push(r.image_key)
    }
    await call('/feedback', { method: 'POST', body: { category: note.category, message: note.message, image_keys: keys, page: note.page, version: note.version } })
  },
  adminOverview: () => call('/admin/overview'),
  adminUsers: (offset = 0, q = '') => call(`/admin/users?limit=50&offset=${offset}&q=${encodeURIComponent(q)}`),
  adminEditUser: (id, patch) => call(`/admin/users/${id}`, { method: 'PATCH', body: patch }),
  adminDeleteUser: async (id, confirm) => void (await call(`/admin/users/${id}?confirm=${encodeURIComponent(confirm)}`, { method: 'DELETE' })),
  adminGivePremium: (id, days) => call(`/admin/users/${id}/premium`, { method: 'POST', body: { days } }),
  adminTakePremium: (id) => call(`/admin/users/${id}/premium`, { method: 'DELETE' }),
  adminScenarios: () => call('/admin/scenarios'),
  adminAddScenario: (body) => call('/admin/scenarios', { method: 'POST', body }),
  adminEditScenario: (id, body) => call(`/admin/scenarios/${encodeURIComponent(id)}`, { method: 'PUT', body }),
  adminShowScenario: (id, active) => call(`/admin/scenarios/${encodeURIComponent(id)}`, { method: 'PATCH', body: { active } }),
  adminDeleteScenario: async (id) => void (await call(`/admin/scenarios/${encodeURIComponent(id)}`, { method: 'DELETE' })),
  adminWords: (offset = 0, q = '', level = '') => call(`/admin/words?limit=30&offset=${offset}&q=${encodeURIComponent(q)}&level=${level}`),
  adminAddWord: (body) => call('/admin/words', { method: 'POST', body }),
  adminEditWord: (id, body) => call(`/admin/words/${id}`, { method: 'PUT', body }),
  adminDeleteWord: async (id) => void (await call(`/admin/words/${id}`, { method: 'DELETE' })),
  adminQuestions: () => call('/admin/questions'),
  adminAddQuestion: (body) => call('/admin/questions', { method: 'POST', body }),
  adminEditQuestion: (id, body) => call(`/admin/questions/${id}`, { method: 'PUT', body }),
  adminShowQuestion: (id, active) => call(`/admin/questions/${id}`, { method: 'PATCH', body: { active } }),
  adminDeleteQuestion: async (id) => void (await call(`/admin/questions/${id}`, { method: 'DELETE' })),
  adminPersonas: () => call('/admin/personas'),
  adminAddPersona: (body) => call('/admin/personas', { method: 'POST', body }),
  adminEditPersona: (id, body) => call(`/admin/personas/${encodeURIComponent(id)}`, { method: 'PUT', body }),
  adminPublishPersona: (id, published) => call(`/admin/personas/${encodeURIComponent(id)}`, { method: 'PATCH', body: { status: published ? 'published' : 'draft' } }),
  adminDeletePersona: async (id) => void (await call(`/admin/personas/${encodeURIComponent(id)}`, { method: 'DELETE' })),
  adminNews: (show, offset = 0, q = '') => call(`/admin/news?show=${show}&limit=30&offset=${offset}&q=${encodeURIComponent(q)}`),
  adminHideArticle: (id, hidden) => call(`/admin/news/${id}`, { method: 'PATCH', body: { hidden } }),
  adminOrders: (status, offset = 0, q = '') => call(`/admin/orders?status=${status}&limit=30&offset=${offset}&q=${encodeURIComponent(q)}`),
  adminCheckOrder: (code) => call(`/admin/orders/${code}/check`, { method: 'POST' }),
  adminLog: (offset = 0, limit = 50) => call(`/admin/log?limit=${limit}&offset=${offset}`),
  adminKeys: () => call('/admin/keys'),
  adminSaveKeys: (values) => call('/admin/keys', { method: 'PUT', body: { values } }),
  adminClearKey: (name) => call(`/admin/keys/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  adminRevealKey: (name) => call(`/admin/keys/${encodeURIComponent(name)}/reveal`, { method: 'POST' }),
  adminRedeploy: () => call('/admin/redeploy', { method: 'POST' }),
  adminTeacherVoices: () => call('/admin/teachers'),
  adminSetTeacherVoice: async (id, clip, text) => {
    const q = text.trim() ? `?text=${encodeURIComponent(text.trim().slice(0, 1000))}` : ''
    const r = await fetch(`${BASE}/admin/teachers/${encodeURIComponent(id)}/voice${q}`, { method: 'PUT', headers: { 'Content-Type': clip.type || 'audio/wav', 'X-Device-Id': deviceId() }, body: clip, credentials: 'include' })
    if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`)
    return r.json()
  },
  adminClearTeacherVoice: (id) => call(`/admin/teachers/${encodeURIComponent(id)}/voice`, { method: 'DELETE' }),
  adminTeacherClip: async (id) => {
    const r = await fetch(`${BASE}/admin/teachers/${encodeURIComponent(id)}/voice`, { headers: { 'X-Device-Id': deviceId() }, credentials: 'include' })
    if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`)
    return r.blob()
  },
  adminTryTeacherVoice: async (id, text) => {
    const r = await fetch(`${BASE}/admin/teachers/${encodeURIComponent(id)}/voice/try`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Device-Id': deviceId() }, body: JSON.stringify(text ? { text: text.slice(0, 800) } : {}), credentials: 'include' })
    if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`)
    return r.blob()
  },
  billing: () => call('/billing'),
  checkout: (product) => call('/billing/checkout', { method: 'POST', body: { product } }),
  billingOrder: (code, cancelled) => call(`/billing/orders/${code}${cancelled ? '?cancelled=true' : ''}`),
  adminFeedback: (status, offset = 0) => call(`/admin/feedback?status=${status}&limit=30&offset=${offset}`),
  adminSetFeedback: async (id, status) => void (await call(`/admin/feedback/${id}`, { method: 'PATCH', body: { status } })),
  adminDeleteFeedback: async (id) => void (await call(`/admin/feedback/${id}`, { method: 'DELETE' })),
  placementQuestions: () => call('/placement/questions'),
  submitPlacement: (answers) => call('/placement', { method: 'POST', body: { answers } }),
  scenarios: () => call('/scenarios'),
  dashboard: () => call('/dashboard'),
  startSession: (scenario_id, persona_id) => call('/sessions', { method: 'POST', body: { scenario_id, persona_id } }),
  teachers: async () => ((await call('/teachers')) as { items: Teacher[] }).items,
  tutorToken: (id) => call(`/sessions/${id}/tutor-token`, { method: 'POST' }),
  findPicturesStatus: () => call('/vocab/pictures/find'),
  findPictures: () => call('/vocab/pictures/find', { method: 'POST' }),
  newsTopics: async () => (await call<{ topics: NewsTopic[] }>('/news/topics')).topics,
  newsLiked: async () => (await call<{ liked: { id: string; opens: number }[] }>('/news/topics')).liked,
  news: (q) => {
    const p = new URLSearchParams({ limit: '24' })
    if (q.topics !== undefined) p.set('topics', q.topics)
    if (q.levels?.length) p.set('levels', q.levels.join(','))
    if (q.maxMinutes) p.set('max_minutes', String(q.maxMinutes))
    if (q.kind) p.set('kind', q.kind)
    if (q.offset) p.set('offset', String(q.offset))
    return call(`/news?${p}`)
  },
  newsArticle: (id) => call(`/news/${id}`),
  newsTranslate: (id) => call(`/news/${id}/translate`, { method: 'POST' }),
  pronSounds: () => call('/pronunciation/sounds'),
  pronWords: () => call('/pronunciation/words'),
  pronIpa: async (words) => {
    const r = await call<{ words: { word: string; ipa: string | null }[] }>(`/pronunciation/ipa?words=${encodeURIComponent(words.join(','))}`)
    return Object.fromEntries(r.words.map((w) => [w.word, w.ipa]))
  },
  pronAssess: (target, wav) => call('/pronunciation/assess', { method: 'POST', body: { target, audio: toBase64(wav) } }),
  pronProgress: () => call('/pronunciation/progress'),
  llmStatus: () => call('/llm/status'),
  assistantReply: (turns, chatId) => call('/assistant/chat', { method: 'POST', body: { messages: turns.slice(-20).map((m) => ({ role: m.who === 'me' ? 'user' : 'assistant', text: m.text.slice(0, 500) })), chat_id: chatId ?? null } }),
  assistantSpeech: async (text) => {
    const r = await fetch(BASE + '/assistant/speech', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Device-Id': deviceId() }, body: JSON.stringify({ text: text.slice(0, 800) }) })
    if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`)
    return r.blob()
  },
  teacherSpeech: async (teacherId, text) => {
    const r = await fetch(`${BASE}/teachers/${encodeURIComponent(teacherId)}/speech`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Device-Id': deviceId() }, body: JSON.stringify({ text: text.slice(0, 800) }) })
    if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`)
    return r.blob()
  },
  speechVoices: () => call('/speech/voices'),
  wordSpeech: async (text, gender, accent) => {
    const r = await fetch(`${BASE}/speech/word?${new URLSearchParams({ text: text.slice(0, 200), gender, accent })}`, { headers: { 'X-Device-Id': deviceId() } })
    if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`)
    return r.blob()
  },
  saveTalk: async (turns) => { await call('/assistant/talk', { method: 'POST', body: { messages: turns.slice(-200).map((m) => ({ role: m.who === 'me' ? 'user' : 'assistant', text: m.text.slice(0, 500) })) } }) },
  assistantChats: () => call('/assistant/chats'),
  assistantChat: (id) => call(`/assistant/chats/${id}`),
  deleteAssistantChat: (id) => call(`/assistant/chats/${id}`, { method: 'DELETE' }),
  teacherReply: (id, _scenario, messages) => call(`/sessions/${id}/reply`, { method: 'POST', body: { messages: toApiMessages(messages.slice(-30)).map((m) => ({ role: m.role, text: m.text.slice(0, 500) })) } }),
  completeSession: (id, messages, seconds) => call(`/sessions/${id}/complete`, { method: 'POST', body: { messages: toApiMessages(messages), seconds: Math.round(seconds) } }),
  activeSession: async (scenarioId) => (await call<{ session: SessionRecord | null }>(`/sessions/active?scenario_id=${encodeURIComponent(scenarioId)}`)).session,
  saveDraft: async (id, messages, seconds) => void (await call(`/sessions/${id}/draft`, { method: 'PUT', body: { messages: toApiMessages(messages.filter((m) => m.text.trim()).slice(-200)).map((m) => ({ ...m, text: m.text.slice(0, 2000) })), seconds: Math.min(6 * 3600, Math.round(seconds)) } })),
  discardSession: async (id) => void (await call(`/sessions/${id}/discard`, { method: 'POST' })),
  pastSessions: (scenarioId) => call(`/sessions?limit=50${scenarioId ? `&scenario_id=${encodeURIComponent(scenarioId)}` : ''}`),
  sessionDetail: (id) => call(`/sessions/${id}`),
  vocab: () => call('/vocab'),
  reviewWord: (id, grade) => call(`/vocab/${id}/review`, { method: 'POST', body: { grade } }),
  learnQueue: (limit) => call(`/vocab/learn?limit=${limit}`),
  learnWord: (id, known) => call(`/vocab/${id}/learn`, { method: 'POST', body: { known } }),
  vocabSchedule: () => call('/vocab/schedule'),
  learningPath: () => call('/path'),
  makePath: (target_level, minutes) => call('/path', { method: 'PUT', body: { target_level, minutes } }),
  removePath: () => call('/path', { method: 'DELETE' }),
  vocabTestInfo: () => call('/vocab-test'),
  vocabTestStart: (quick) => call('/vocab-test/start', { method: 'POST', body: { quick } }),
  vocabTestNext: (answers, quick) => call('/vocab-test/next', { method: 'POST', body: { answers, quick } }),
  vocabTestFinish: (answers, quick) => call('/vocab-test/finish', { method: 'POST', body: { answers, quick } }),
  vocabProgress: () => call('/vocab/progress'),
  addWords: async (words) => void (await call('/vocab', { method: 'POST', body: { words } })),
  createWord: (input) => call('/vocab/words', { method: 'POST', body: input }),
  importWords: (rows) => call('/vocab/words/import', { method: 'POST', body: { rows } }),
  searchDictionary: (q, limit, offset, byWord) => call(`/vocab/dictionary?q=${encodeURIComponent(q)}&limit=${limit}&offset=${offset}${byWord ? '&by_word=true' : ''}`),
  suggestWord: (word) => call('/vocab/suggest', { method: 'POST', body: { word } }),
  dictionaryPictures: (id, q) => call(`/vocab/dictionary/${id}/picture-candidates?q=${encodeURIComponent(q)}`),
  addDictionaryWord: (id, choice) => call(`/vocab/dictionary/${id}`, { method: 'POST', body: choice }),
  packs: () => call('/packs'),
  packWords: (id) => call(`/packs/${id}/words`),
  pack: (id) => call(`/packs/${id}`),
  packAdd: (pack, wordId) => call(`/packs/${pack}/words/${wordId}/add`, { method: 'POST' }),
  packKnown: (pack, wordId) => call(`/packs/${pack}/words/${wordId}/known`, { method: 'POST' }),
  packUnknown: (pack, wordId) => call(`/packs/${pack}/words/${wordId}/known`, { method: 'DELETE' }),
  vocabPictures: () => call('/vocab/pictures'),
  uploadImage: async (image) => {
    const r = await call<{ image_key: string; url: string; headers: Record<string, string> }>('/vocab/images', { method: 'POST', body: { content_type: image.type, size: image.size } })
    // straight to the bucket: the picture never passes through the API, and the bucket gets no Parlavo headers
    const put = await fetch(r.url, { method: 'PUT', headers: r.headers, body: image })
    if (!put.ok) throw new Error(`${put.status} {"detail":"upload_failed"}`)
    return r.image_key
  },
  pictureCandidates: (id, q) => call(`/vocab/${id}/picture-candidates?q=${encodeURIComponent(q)}`),
  choosePicture: (id, picked) => call(`/vocab/${id}/picture`, { method: 'POST', body: picked }),
  autoPicture: (id) => call(`/vocab/${id}/auto-picture`, { method: 'POST' }),
  setWordImage: (id, imageKey) => (imageKey === null ? call(`/vocab/${id}/image`, { method: 'DELETE' }) : call(`/vocab/${id}/image`, { method: 'PUT', body: { image_key: imageKey } })),
  deleteWord: (id) => call(`/vocab/${id}`, { method: 'DELETE' }),
  deleteWords: async (ids) => (await call<{ removed: number }>('/vocab/remove', { method: 'POST', body: { ids } })).removed,
  progress: () => call('/progress'),
  achievements: () => call('/achievements'),
  arena: () => call('/arena'),
  arenaInbox: () => call('/arena/inbox'),
  arenaNewCode: () => call('/arena/code', { method: 'POST' }),
  addFriend: (code) => call('/arena/friends', { method: 'POST', body: { code } }),
  acceptFriend: (id) => call(`/arena/friends/${id}/accept`, { method: 'POST' }),
  removeFriend: (id) => call(`/arena/friends/${id}`, { method: 'DELETE' }),
  board: (by) => call(`/arena/board?by=${by}`),
  challenge: (friend_id, source) => call('/arena/duels', { method: 'POST', body: { friend_id, source } }),
  duel: (id) => call(`/arena/duels/${id}`),
  duelNext: (id) => call(`/arena/duels/${id}/next`, { method: 'POST' }),
  duelAnswer: (id, index, choice) => call(`/arena/duels/${id}/answer`, { method: 'POST', body: { index, choice } }),
  declineDuel: (id) => call(`/arena/duels/${id}/decline`, { method: 'POST' }),
}

/** The same badges as the API's `BADGES`: [id, metric, target]. */
const OFFLINE_BADGES: [string, string, number][] = [
  ['first_session', 'sessions', 1], ['sessions_10', 'sessions', 10], ['sessions_25', 'sessions', 25],
  ['streak_3', 'longest_streak', 3], ['streak_7', 'longest_streak', 7], ['streak_30', 'longest_streak', 30],
  ['minutes_30', 'minutes', 30], ['minutes_120', 'minutes', 120],
  ['words_10', 'words_learned', 10], ['words_50', 'words_learned', 50], ['high_score', 'best_score', 90],
]

/** In-memory stand-in so the UI is fully usable without a server. Nothing is persisted. */
export function createOfflineBackend(): Backend {
  let pathPrefs: { target: Level; minutes: number } | null = null
  const mineOf = new Map<number, { senses: number[] | null; definition: string | null; example: string | null }>() // what the demo's learner chose when adding a dictionary word
  const chats = new Map<string, AssistantChat>() // the demo's saved assistant conversations, the one used last at the end
  let chatSeq = 0
  let user: User = { id: 'offline', name: 'Minh', goal: '', level: 'B1', level_name: 'Intermediate', next_level: 'B2', level_progress: 62, onboarded: false, avatar: null, avatars_enabled: true, premium: false, account: null, settings: { fix_on: true, pace: 'Normal', daily_goal_min: 10, ui_lang: 'English', mascot: 'pip', mascot_on: true, nudge_on: true, frame: '', news_topics: [], rev_new_limit: 20, rev_limit: 100, rev_random: false, rev_auto_speak: false, rev_show_image: true, rev_show_english: true, rev_show_example: true } }
  const names: Record<string, string> = { A1: 'Beginner', A2: 'Elementary', B1: 'Intermediate', B2: 'Upper intermediate', C1: 'Advanced', C2: 'Proficient' }
  const setLevel = (l: Level) => {
    const i = LEVELS.indexOf(l)
    user = { ...user, level: l, level_name: names[l], next_level: LEVELS[i + 1] ?? null }
  }
  const words = new Map<number, { w: VocabWord; reps: number; due: boolean; level: number; lapses: number; dueAt: number }>(OFFLINE_VOCAB.map((v) => [v.id, { w: { ...v, level: v.level as Level, custom: false, status: 'due_now', reps: 0 }, reps: 0, due: true, level: 0, lapses: 0, dueAt: 0 }]))
  const known = new Set<number>() // the words said to be known in the offline word set
  const offlineIds = () => OFFLINE_DICTIONARY.map((d) => d.id)
  const offlinePack = (): PackSummary => {
    const ids = offlineIds()
    const added = ids.filter((i) => words.has(i)).length
    const k = ids.filter((i) => known.has(i) && !words.has(i)).length
    return { id: 'demo-1', set: 'demo', part: 1, parts: 1, title: 'Starter words', title_vi: 'Từ khởi đầu', description: 'A few words to try the word sets.', description_vi: 'Vài từ để thử bộ từ vựng.', source: 'Parlavo demo', license: '', url: '', total: ids.length, added, known: k, left: ids.length - added - k }
  }
  const offlineCard = async (): Promise<PackCard> => {
    const next = OFFLINE_DICTIONARY.find((d) => !words.has(d.id) && !known.has(d.id))
    return { pack: offlinePack(), word: next ? { id: next.id, word: next.word, pos: next.pos, level: next.level as Level, phonetic: null, definition: next.definition, example: next.example, image: null, in_my_list: false } : null }
  }
  const buildPath = (target: Level, minutes: number) => offlinePath(user.level, user.level_progress, target, minutes, OFFLINE_SCENARIOS, new Set(), [...words.values()].filter((e) => e.due).length)
  const wordList = (): VocabWord[] => [...words.values()].map(({ w, reps, due, level, lapses, dueAt }) => ({ ...w, reps, srs_level: level, lapses, due_at: new Date(dueAt).toISOString(), status: level === 0 && reps === 0 ? 'new' : due ? 'due_now' : isLearned(level) ? 'learned' : 'due_soon' }))
  const history: Progress['history'] = []
  const opened = new Map<string, string>() // session id -> scenario id
  const finished = new Map<string, SessionRecord>() // the demo keeps finished chats until the page reloads; an unfinished one is not kept
  let nextWordId = 1000
  const reviewedToday = new Set<number>()
  const pictures = new Map<string, string>() // offline "uploads": key -> object URL, gone on reload like everything else
  /** What the API does for a learner's own word (the offline list has no shared words to merge with). */
  const addOwn = (raw: Record<string, unknown>): VocabWord => {
    const c = cleanRow(raw)
    if ('issue' in c) throw new Error(`422 {"detail":"${c.issue}"}`)
    if (wordList().some((w) => w.word.toLowerCase() === c.row.word && w.pos === c.row.pos)) throw new Error('409 {"detail":"already_in_list"}')
    if (wordList().filter((w) => w.custom).length >= 300) throw new Error('409 {"detail":"too_many_words"}')
    const { image, ...fields } = c.row
    const key = typeof raw.image_key === 'string' ? raw.image_key : ''
    const w: VocabWord = { id: nextWordId++, ...fields, phonetic: null, custom: true, image: (key && pictures.get(key)) || image || null, status: 'due_now', reps: 0 }
    words.set(w.id, { w, reps: 0, due: true, level: 0, lapses: 0, dueAt: 0 })
    return w
  }
  let seconds = 0

  const analyze = (scenario: Scenario, msgs: ChatMsg[]): Analysis => {
    const text = msgs.filter((m) => m.who === 'me').map((m) => m.text.toLowerCase()).join(' ')
    const used = scenario.targets.filter((t) => text.includes(t))
    const turns = msgs.filter((m) => m.who === 'me').length
    const fixes = msgs.flatMap((m) => (m.who === 'me' && m.fix ? [m.fix] : []))
    const ratio = scenario.targets.length ? used.length / scenario.targets.length : 1
    const score = turns === 0 ? 0 : Math.max(0, Math.min(100, Math.round(55 + 35 * ratio + Math.min(turns, 6) - 4 * fixes.length)))
    const title = turns === 0 ? 'Session ended before you spoke.' : fixes.length === 0 ? 'Good session. No corrections needed.' : 'Good session. Review the corrections below.'
    return { score, title, corrections: fixes, used_targets: used, new_words: scenario.targets.filter((t) => !used.includes(t)).map((word) => ({ word, definition: '' })), notes: '', source: 'heuristic' }
  }

  const self: Backend = {
    offline: true,
    me: async () => user,
    updateMe: async (p) => ((user = { ...user, name: p.name ?? user.name, goal: p.goal ?? user.goal, age_band: p.age_band ?? user.age_band, settings: { ...user.settings, ...p.settings } }), user),
    uploadAvatar: async (image) => {
      const key = `offline-avatar-${pictures.size + 1}`
      pictures.set(key, URL.createObjectURL(image))
      return key
    },
    setAvatar: async (imageKey) => ((user = { ...user, avatar: imageKey ? (pictures.get(imageKey) ?? null) : null }), user),
    sendFeedback: async () => undefined, // nobody to send it to
    adminOverview: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminUsers: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminEditUser: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminDeleteUser: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminGivePremium: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminTakePremium: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminScenarios: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminAddScenario: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminEditScenario: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminShowScenario: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminDeleteScenario: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminWords: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminAddWord: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminEditWord: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminDeleteWord: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminQuestions: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminAddQuestion: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminEditQuestion: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminShowQuestion: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminDeleteQuestion: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminPersonas: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminAddPersona: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminEditPersona: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminPublishPersona: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminDeletePersona: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminNews: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminHideArticle: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminOrders: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminCheckOrder: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminLog: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminKeys: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminSaveKeys: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminClearKey: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminRevealKey: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminRedeploy: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminTeacherVoices: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminSetTeacherVoice: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminClearTeacherVoice: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminTeacherClip: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminTryTeacherVoice: async () => { throw new Error('403 {"detail":"forbidden"}') },
    billing: async () => ({ enabled: false, account: false, premium: false, premium_until: null, limits: null, products: [], orders: [] }), // no server, nothing to buy from
    checkout: async () => { throw new Error('503 {"detail":"payments_not_set_up"}') },
    billingOrder: async () => { throw new Error('404 {"detail":"order_not_found"}') },
    adminFeedback: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminSetFeedback: async () => { throw new Error('403 {"detail":"forbidden"}') },
    adminDeleteFeedback: async () => { throw new Error('403 {"detail":"forbidden"}') },
    placementQuestions: async () => OFFLINE_QUESTIONS.map(({ id, prompt, options }) => ({ id, prompt, options })),
    submitPlacement: async (answers) => {
      const score = answers.filter((a) => OFFLINE_QUESTIONS.find((q) => q.id === a.question_id)?.answer === a.choice).length
      const answered = answers.length // stopped early: scored on what was answered, like the server
      const share = answered ? score / answered : 0
      setLevel(share >= 0.9 ? 'B2' : share >= 0.5 ? 'B1' : 'A2')
      user = { ...user, onboarded: true, level_progress: 0 }
      return { score, total: OFFLINE_QUESTIONS.length, answered, level: user.level, level_name: user.level_name, user }
    },
    scenarios: async () => OFFLINE_SCENARIOS,
    dashboard: async () => {
      const recs = [...OFFLINE_SCENARIOS].sort((a, b) => Math.abs(LEVELS.indexOf(a.level) - LEVELS.indexOf(user.level)) - Math.abs(LEVELS.indexOf(b.level) - LEVELS.indexOf(user.level))).slice(0, 3)
      return {
        user,
        next: recs[0],
        recommended: recs,
        streak: seconds >= 60 ? 1 : 0,
        words_learned: wordList().filter((w) => w.status === 'learned').length,
        daily: [
          { key: 'speak', value: Math.floor(seconds / 60), target: user.settings.daily_goal_min, unit: 'min', done: seconds / 60 >= user.settings.daily_goal_min },
          { key: 'review', value: [...words.values()].filter((w) => w.reps > 0).length, target: 5, unit: 'words', done: false },
          { key: 'scenario', value: history.length, target: 1, unit: 'scenario', done: history.length > 0 },
        ],
      }
    },
    startSession: async (scenarioId) => {
      const id = `offline-${Date.now()}`
      opened.set(id, scenarioId)
      return { id }
    },
    activeSession: async () => null,
    saveDraft: async () => undefined,
    discardSession: async (id) => void opened.delete(id),
    pastSessions: async (scenarioId) => [...finished.values()].filter((s) => !scenarioId || s.scenario.id === scenarioId).map((s) => ({ id: s.id, scenario_id: s.scenario.id, title: s.scenario.title, ended_at: s.ended_at ?? '', seconds: s.seconds, score: s.score })),
    sessionDetail: async (id) => {
      const s = finished.get(id)
      if (!s) throw new Error('404 {"detail":"Session not found"}')
      return s
    },
    teachers: async () => [], // offline the scripted teacher answers: no teacher to pick
    tutorToken: async () => { throw new Error('offline') },
    findPicturesStatus: async () => ({ running: false, busy: false, total: 0, done: 0, found: 0, no_match: 0, stopped: '', finished_at: null, waiting: 0, available: false }),
    findPictures: async () => { throw new Error('offline') },
    newsTopics: async () => [],
    newsLiked: async () => [],
    news: async () => ({ items: [], more: false, topics: [], mine: [], refreshing: false }),
    newsArticle: async () => { throw new Error('offline') },
    newsTranslate: async () => { throw new Error('offline') },
    pronSounds: async () => [],
    pronWords: async () => [],
    pronIpa: async () => ({}),
    pronAssess: async () => { throw new Error('offline') },
    pronProgress: async () => ({ items: [], average: null }),
    llmStatus: async () => ({ configured: false, ok: false, model: '', detail: 'offline' }),
    assistantSpeech: async () => { throw new Error('offline') },
    teacherSpeech: async () => { throw new Error('offline') },
    speechVoices: async () => ({}),
    wordSpeech: async () => { throw new Error('offline') },
    assistantReply: async (turns, chatId) => {
      const reply = scriptedAssistant(turns.at(-1)?.text ?? '')
      const last = { role: 'user' as const, text: turns.at(-1)?.text ?? '' }
      const chat = (chatId && chats.get(chatId)) || { id: `offline-${++chatSeq}`, title: last.text.slice(0, 40), updated_at: '', messages: turns.slice(0, -1).map((m) => ({ role: (m.who === 'me' ? 'user' : 'assistant') as 'user' | 'assistant', text: m.text })) }
      chat.messages = [...chat.messages, last, { role: 'assistant' as const, text: reply }].slice(-100)
      chat.updated_at = new Date().toISOString()
      chats.delete(chat.id)
      chats.set(chat.id, chat) // the one used last goes to the end
      while (chats.size > 5) chats.delete(chats.keys().next().value as string)
      return { reply, source: 'scripted' as const, chat_id: chat.id }
    },
    saveTalk: async (turns) => {
      const id = `offline-${++chatSeq}`
      chats.set(id, { id, title: '🎙 ' + (turns.find((m) => m.who === 'me')?.text ?? '').slice(0, 40), updated_at: new Date().toISOString(), messages: turns.map((m) => ({ role: (m.who === 'me' ? 'user' : 'assistant') as 'user' | 'assistant', text: m.text })) })
      while (chats.size > 5) chats.delete(chats.keys().next().value as string)
    },
    assistantChats: async () => [...chats.values()].reverse().map((c) => ({ id: c.id, title: c.title, updated_at: c.updated_at, messages: c.messages.length })),
    assistantChat: async (id) => { const c = chats.get(id); if (!c) throw new Error('404'); return c },
    deleteAssistantChat: async (id) => void chats.delete(id),
    teacherReply: async (_id, scenario, messages) => ({ reply: scriptedReply(scenario, messages), source: 'scripted' }),
    completeSession: async (id, messages, secs) => {
      const scenario = OFFLINE_SCENARIOS.find((s) => s.id === opened.get(id)) ?? OFFLINE_SCENARIOS.find((s) => messages.length && s.opener === messages[0].text) ?? OFFLINE_SCENARIOS[0]
      const analysis = analyze(scenario, messages)
      seconds += secs
      const ended = new Date().toISOString()
      history.unshift({ id, title: scenario.title, ended_at: ended, score: analysis.score })
      finished.set(id, { id, scenario, status: 'done', started_at: null, ended_at: ended, seconds: Math.round(secs), score: analysis.score, analysis, messages: toApiMessages(messages) as SessionRecord['messages'] })
      opened.delete(id)
      return { id, scenario, seconds: Math.round(secs), score: analysis.score, analysis, messages: toApiMessages(messages) as SessionResult['messages'], level_change: null, new_badges: history.length === 1 ? ['first_session'] : [], user }
    },
    vocab: async () => {
      const list = wordList()
      return { due_now: list.filter((w) => w.status === 'due_now').length, learned: list.filter((w) => w.status === 'learned').length, images_enabled: true, words: list }
    },
    vocabProgress: async () => {
      const today = reviewedToday.size
      const done = today >= REVIEW_GOAL
      const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
      const week = Array.from({ length: 7 }, (_, i) => {
        const d = new Date(Date.now() - (6 - i) * 86400000)
        return { date: d.toISOString().slice(0, 10), day: days[d.getUTCDay()], reviews: i === 6 ? today : 0, met: i === 6 && done }
      })
      return { goal: REVIEW_GOAL, today, done, streak: done ? 1 : 0, longest: done ? 1 : 0, at_risk: false, week }
    },
    reviewWord: async (id, grade) => {
      reviewedToday.add(id) // a word counts once a day, like the API
      const e = words.get(id)!
      const o = outcome(e.level, e.lapses, grade)
      e.lapses += grade === 'again' && e.level > 0 ? 1 : 0
      e.level = o.level
      e.reps = grade === 'again' ? 0 : e.reps + 1
      e.dueAt = Date.now() + o.minutes * 60_000
      e.due = false // due again when the time comes (the demo has no clock running: a word due in minutes or hours counts as waiting)
      if (grade === 'again') e.due = true // forgotten: it is still on the list to do now
      return wordList().find((w) => w.id === id)!
    },
    learnQueue: async (limit) => {
      const waiting = wordList().filter((w) => w.status === 'new')
      return { total: waiting.length, words: waiting.slice(0, limit) }
    },
    learnWord: async (id, known) => {
      const e = words.get(id)!
      if (e.level === 0 && e.reps === 0) {
        reviewedToday.add(id)
        e.level = known ? 3 : 1
        e.reps = 1
        e.dueAt = Date.now() + (known ? 48 : 2) * 3_600_000
        e.due = false
      }
      return wordList().find((w) => w.id === id)!
    },
    learningPath: async () => ({ path: pathPrefs ? buildPath(pathPrefs.target, pathPrefs.minutes) : null }),
    makePath: async (target, minutes) => {
      if (LEVELS.indexOf(target) <= LEVELS.indexOf(user.level)) throw new Error('422 {"detail":"target_not_higher"}')
      pathPrefs = { target, minutes }
      return { path: buildPath(target, minutes) }
    },
    removePath: async () => void (pathPrefs = null),
    vocabTestInfo: async () => ({ results: [], levels: [], available: false }), // the word list lives on the server
    vocabTestStart: async () => Promise.reject(new Error('test_unavailable')),
    vocabTestNext: async () => Promise.reject(new Error('test_unavailable')),
    vocabTestFinish: async () => Promise.reject(new Error('test_unavailable')),
    // the arena needs other learners, so the offline demo has none of it
    arena: async () => Promise.reject(new Error('arena_offline')),
    arenaInbox: async () => ({ requests: [], to_play: [], results: [] }),
    arenaNewCode: async () => Promise.reject(new Error('arena_offline')),
    addFriend: async () => Promise.reject(new Error('arena_offline')),
    acceptFriend: async () => Promise.reject(new Error('arena_offline')),
    removeFriend: async () => Promise.reject(new Error('arena_offline')),
    board: async () => Promise.reject(new Error('arena_offline')),
    challenge: async () => Promise.reject(new Error('arena_offline')),
    duel: async () => Promise.reject(new Error('arena_offline')),
    duelNext: async () => Promise.reject(new Error('arena_offline')),
    duelAnswer: async () => Promise.reject(new Error('arena_offline')),
    declineDuel: async () => Promise.reject(new Error('arena_offline')),
    vocabSchedule: async () => {
      const list = [...words.values()]
      const counts = Array.from({ length: 7 }, (_, i) => list.filter((e) => e.level === i).length)
      const now = Date.now()
      const forecast = Array.from({ length: 7 }, (_, i) => {
        const day = new Date(now + i * 86_400_000).toISOString().slice(0, 10)
        return { date: day, count: list.filter((e) => !e.due && e.dueAt > now && new Date(e.dueAt).toISOString().slice(0, 10) === day).length }
      })
      const upcoming = list.filter((e) => !e.due && e.dueAt > now).map((e) => e.dueAt)
      return { total: list.length, due_now: list.filter((e) => e.due && !(e.level === 0 && e.reps === 0)).length, new: counts[0], learned: list.filter((e) => isLearned(e.level)).length, levels: [2, 24, 48, 72, 120, 192].map((h, i) => ({ level: i + 1, wait_hours: h, count: counts[i + 1] })), forecast, next_due_at: upcoming.length ? new Date(Math.min(...upcoming)).toISOString() : null }
    },
    addWords: async () => undefined,
    searchDictionary: async (q, limit, offset, byWord) => {
      const n = normalizeQuery(q)
      const all = [...OFFLINE_VOCAB, ...OFFLINE_DICTIONARY]
      if (!n) return { total: byWord ? new Set(all.map((d) => d.word)).size : all.length, items: [] }
      const vietnamese = isVietnamese(n)
      const byMeaning = (d: object) => ((d as { definition_vi?: string | null }).definition_vi ?? '').toLowerCase().includes(n)
      let matched: 'word' | 'meaning' = vietnamese ? 'meaning' : 'word'
      let hits = all
        .filter((d) => (vietnamese ? byMeaning(d) : d.word.startsWith(n)))
        .sort((a, b) => Number(b.word === n) - Number(a.word === n) || a.level.localeCompare(b.level) || a.word.localeCompare(b.word) || a.pos.localeCompare(b.pos))
      if (byWord && !hits.length && !vietnamese) { // no English word starts with it: maybe Vietnamese without accents
        hits = all.filter(byMeaning)
        matched = hits.length ? 'meaning' : 'word'
      }
      const page = byWord ? hits.filter((d) => [...new Set(hits.map((h) => h.word))].slice(offset, offset + limit).includes(d.word)) : hits.slice(offset, offset + limit)
      return { total: byWord ? new Set(hits.map((h) => h.word)).size : hits.length, matched, items: page.map((d) => ({ id: d.id, word: d.word, pos: d.pos, level: d.level as Level, phonetic: 'phonetic' in d ? d.phonetic : null, definition: d.definition, definition_vi: 'definition_vi' in d ? d.definition_vi : null, example: d.example, image: null, in_my_list: words.has(d.id), my_senses: mineOf.get(d.id)?.senses ?? null, my_definition: mineOf.get(d.id)?.definition ?? null, my_example: mineOf.get(d.id)?.example ?? null })) }
    },
    packs: async () => [offlinePack()],
    packWords: async () => OFFLINE_DICTIONARY.map((d) => ({ id: d.id, word: d.word, pos: d.pos, level: d.level as Level, status: words.has(d.id) ? 'added' : known.has(d.id) ? 'known' : 'todo' })),
    pack: async () => offlineCard(),
    packAdd: async (_p, id) => (await self.addDictionaryWord(id), known.delete(id), offlineCard()),
    packKnown: async (_p, id) => (known.add(id), offlineCard()),
    packUnknown: async (_p, id) => (known.delete(id), offlineCard()),
    vocabPictures: async () => {
      const list = wordList()
      const with_picture = list.filter((w) => w.image).length
      return { days: 3, recent: list.length, recent_with_picture: with_picture, total: list.length, with_picture, words: list.map((w) => ({ id: w.id, word: w.word, pos: w.pos, has_picture: !!w.image })).sort((a, c) => Number(a.has_picture) - Number(c.has_picture)) }
    },
    suggestWord: async () => { throw new Error('offline') },
    dictionaryPictures: async () => { throw new Error('offline') },
    addDictionaryWord: async (id, choice) => {
      const d = [...OFFLINE_VOCAB, ...OFFLINE_DICTIONARY].find((x) => x.id === id)
      if (!d) throw new Error('404 {"detail":"Word not found"}')
      const already = words.has(id)
      if (!already) words.set(id, { w: { id, word: d.word, pos: d.pos, level: d.level as Level, phonetic: 'phonetic' in d ? d.phonetic : null, definition: d.definition, example: d.example, custom: false, status: 'due_now', reps: 0 }, reps: 0, due: true, level: 0, lapses: 0, dueAt: 0 })
      const e = words.get(id)
      if (choice && e) {
        const all = splitSenses('definition_vi' in d ? d.definition_vi : '')
        const kept = choice.senses ? textFor(all, choice.senses) : all.join('; ')
        const def = choice.definition && choice.definition !== kept ? choice.definition : null
        e.w = { ...e.w, definition_vi: def ?? (kept || null), example: choice.example && choice.example !== d.example ? choice.example : d.example }
        mineOf.set(id, { senses: choice.senses, definition: def, example: choice.example && choice.example !== d.example ? choice.example : null })
      }
      return { word: wordList().find((w) => w.id === id)!, already, mine: mineOf.get(id) ?? { senses: null, definition: null, example: null } }
    },
    createWord: async (input) => {
      const w = addOwn(input)
      return { word: w, existing: false }
    },
    importWords: async (rows) => {
      const report: ImportReport = { added: 0, existing: 0, skipped: [] }
      rows.forEach((raw, i) => {
        try {
          addOwn(raw)
          report.added++
        } catch (e) {
          report.skipped.push({ row: i + 1, word: String(raw.word ?? '').slice(0, 80), reason: apiErrorCode(e) ?? 'word_invalid' })
        }
      })
      return report
    },
    uploadImage: async (image) => {
      const key = `offline-picture-${pictures.size + 1}`
      pictures.set(key, URL.createObjectURL(image))
      return key
    },
    setWordImage: async (id, imageKey) => {
      const e = words.get(id)
      if (!e?.w.custom) throw new Error('404 {"detail":"Word not found"}')
      e.w = { ...e.w, image: imageKey ? (pictures.get(imageKey) ?? null) : null }
      return wordList().find((w) => w.id === id)!
    },
    // the offline demo has no web to search
    pictureCandidates: async () => { throw new Error('503 {"detail":"picture_search_off"}') },
    choosePicture: async () => { throw new Error('503 {"detail":"picture_search_off"}') },
    autoPicture: async () => { throw new Error('503 {"detail":"picture_search_off"}') },
    deleteWord: async (id) => {
      words.delete(id) // a word of the app dictionary only leaves the learner's list
    },
    deleteWords: async (ids) => ids.filter((id) => words.delete(id)).length,
    achievements: async () => {
      const minutes = Math.floor(seconds / 60)
      const stats: Record<string, number> = {
        sessions: history.length,
        best_score: Math.max(0, ...history.map((h) => h.score ?? 0)),
        minutes,
        longest_streak: minutes >= 1 ? 1 : 0,
        words_learned: wordList().filter((w) => w.status === 'learned').length,
      }
      const today = new Date()
      const calendar = Array.from({ length: 84 }, (_, i) => ({ date: new Date(today.getTime() - (83 - i) * 86400000).toISOString().slice(0, 10), minutes: i === 83 ? Math.round((seconds / 60) * 10) / 10 : 0 }))
      return {
        xp: minutes * 2 + history.length * 20,
        streak: { current: stats.longest_streak, longest: stats.longest_streak },
        totals: { sessions: stats.sessions, minutes, words_learned: stats.words_learned, best_score: stats.best_score },
        calendar,
        badges: OFFLINE_BADGES.map(([id, metric, target]) => ({ id, target, progress: Math.min(stats[metric], target), earned: stats[metric] >= target, earned_at: stats[metric] >= target ? new Date().toISOString() : null })),
        new_badges: [],
      }
    },
    progress: async () => {
      const cur = LEVELS.indexOf(user.level)
      const today = new Date()
      return {
        levels: LEVELS.map((level, i) => ({ level, words_from: [0, 1000, 2500, 4500, 7000, 10500][i], state: i < cur ? 'done' : i === cur ? 'current' : 'locked', percent: i === cur ? user.level_progress : i < cur ? 100 : 0 })),
        week: Array.from({ length: 7 }, (_, i) => {
          const d = new Date(today.getTime() - (6 - i) * 86400000)
          return { date: d.toISOString().slice(0, 10), day: d.toLocaleDateString('en-GB', { weekday: 'short' }), minutes: i === 6 ? Math.round(seconds / 60) : 0 }
        }),
        history: history.slice(0, 10),
      }
    },
  }
  return self
}

/** Use the API if it answers, otherwise fall back to the offline demo. */
/** Told whenever words are reviewed, added or removed, so that the page showing the vocabulary and the daily progress buttons can refresh. */
export const VOCAB_CHANGED = 'talkwise:vocab-changed'
const notifyVocabChanged = () => typeof window !== 'undefined' && window.dispatchEvent(new Event(VOCAB_CHANGED))

const CHANGES_VOCAB = ['reviewWord', 'createWord', 'addDictionaryWord', 'importWords', 'deleteWord', 'deleteWords', 'packAdd', 'choosePicture', 'autoPicture', 'learnWord'] as const

/** The same backend, announcing a change to the vocabulary after each call that makes one. */
export function notifying(b: Backend): Backend {
  const wrapped: Record<string, unknown> = { ...b }
  for (const name of CHANGES_VOCAB) {
    const call = b[name] as (...args: unknown[]) => Promise<unknown>
    wrapped[name] = async (...args: unknown[]) => {
      const result = await call.apply(b, args)
      notifyVocabChanged()
      return result
    }
  }
  return wrapped as unknown as Backend
}

export async function detectBackend(): Promise<Backend> {
  try {
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), 2500)
    const r = await fetch(BASE + '/placement/questions', { signal: ctrl.signal })
    clearTimeout(t)
    if (r.ok) return notifying(withReadCache(apiBackend)) // the reads are kept (readCache.ts); it sits inside notifying so that a change is known to the cache before the page is told to refresh
  } catch {
    /* unreachable */
  }
  return notifying(withReadCache(createOfflineBackend()))
}

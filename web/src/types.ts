export type Level = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2'
export const LEVELS: Level[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']

export type Scenario = {
  id: string
  title: string
  level: Level
  minutes: number
  description: string
  goal: string
  opener: string
  targets: string[]
  /** Teacher lines used by demo mode when you type instead of speak. */
  replies?: string[] | null
  /** Translated interface text. The practice lines (opener, targets) are always English. */
  i18n?: { vi?: { title: string; description: string; goal: string } } | null
}

export type Settings = { fix_on: boolean; pace: string; daily_goal_min: number; ui_lang: string; mascot: string; mascot_on: boolean; nudge_on?: boolean; frame: string; news_topics: string[]; rev_new_limit: number; rev_limit: number; rev_random: boolean; rev_auto_speak: boolean; rev_show_image: boolean; rev_show_english: boolean; rev_show_example: boolean; board_hidden?: boolean; arena_on?: boolean } // mascot and frame: an id from mascots.ts, or '' for none

export type User = {
  id: string
  name: string
  goal: string
  level: Level
  level_name: string
  next_level: Level | null
  /** percent toward the next level */
  level_progress: number
  onboarded: boolean
  age_band?: AgeBand | null // how the teacher addresses the learner; null until the learner says
  persona_id?: string | null // the teacher picked last time (picked first again)
  avatar?: string | null // where to fetch the profile picture, if there is one
  avatars_enabled?: boolean // whether pictures can be kept (the image bucket is set up)
  premium?: boolean // a Premium plan is running: the four Premium buddies and the gold frame can be picked
  admin?: boolean // may open the admin pages (a Google account listed in ADMIN_EMAILS on the server)
  account?: { provider: 'google' | 'password'; email: string | null; verified?: boolean } | null // set when signed in to an account; null for a guest. email null: a password account whose address went to its owner
  settings: Settings
}

export type Daily = { key: 'speak' | 'review' | 'scenario'; value: number; target: number; unit: string; done: boolean }
export type Dashboard = { user: User; next: Scenario | null; recommended: Scenario[]; streak: number; words_learned: number; daily: Daily[] }

export type Fix = { wrong: string; right: string; why: string }
/** A piece of the AI teacher's line (English Tutor): English practice text, or a Vietnamese explanation. */
export type Segment = { lang: 'vi' | 'en'; text: string }
/** `parts`: the teacher's line from English Tutor, piece by piece (`text` is all of it). */
export type ChatMsg = { who: 'ai' | 'me'; text: string; fix?: Fix; parts?: Segment[]; /** the teacher who said it (their voice reads it) */ by?: string }
/** Where the page talks to the AI teacher service for one practice chat: its address and a short-lived token. */
export type AgeBand = 'under_18' | 'adult' | 'senior'
/** A teacher the learner can pick for a practice chat (English Tutor's teachers). */
export type Teacher = { id: string; name: string; gender: 'female' | 'male'; age_band: string; description: string; avatar: string | null; /** their lines can be read by the voice-cloning service */ has_voice?: boolean }
export type EnglishTutorConn = { url: string; token: string; expires_at: string }

export type Analysis = {
  score: number
  title: string
  corrections: Fix[]
  used_targets: string[]
  new_words: { word: string; definition: string }[]
  notes: string
  source: 'heuristic' | 'llm'
}
export type SessionResult = {
  id: string
  scenario: Scenario
  seconds: number
  score: number | null
  analysis: Analysis
  messages: { role: 'user' | 'assistant'; text: string; fix?: Fix | null }[]
  level_change: { from: Level; to: Level } | null
  /** ids of badges earned by finishing this session */
  new_badges?: string[]
  user: User
}

/** A finished practice chat as the lists show it (newest first). */
export type PastSession = { id: string; scenario_id: string | null; title: string; ended_at: string; seconds: number; score: number | null }
/** One practice chat, with every line said: a finished one to read again, or the unfinished one to carry on. */
export type SessionRecord = {
  id: string
  scenario: Scenario
  status: 'active' | 'done' | 'abandoned'
  started_at: string | null
  ended_at: string | null
  seconds: number
  score: number | null
  analysis: Analysis | null
  /** `by`: the teacher who said the line (unfinished English Tutor chats) */
  messages: { role: 'user' | 'assistant'; text: string; fix?: Fix | null; by?: string | null }[]
  /** the teacher of an unfinished chat, and where the page streams the teacher from when English Tutor holds it */
  persona_id?: string | null
  english_tutor?: EnglishTutorConn
}

export type Question = { id: number; prompt: string; options: string[] }
export type PlacementResult = { score: number; total: number; answered?: number; by_level?: Record<string, { right: number; asked: number }>; level: Level; level_name: string; user: User }

export type VocabWord = {
  id: number
  word: string
  pos: string
  level: Level
  level_estimated?: boolean // the level is an estimate (a word of the shared dictionary that has none of its own)
  level_source?: string // where the estimate comes from: ai | entry | rank
  phonetic: string | null
  definition: string
  definition_vi?: string | null // the meaning in Vietnamese: shown first (meaning.ts); some words have only this one
  example: string
  custom?: boolean // a word this learner added (the API always sends it; the offline demo does too)
  image?: string | null // where to fetch the word's picture, if it has one
  image_credit?: string | null // who a picture found on the web is credited to
  image_auto?: boolean // a shared word's picture that was found by search: a learner may replace or remove it (one from a set may not)
  status: 'new' | 'learned' | 'due_now' | 'due_soon' // new: added but not yet through the learning step (see Learn.tsx)
  reps: number
  srs_level?: number // the memory level 0 (not reviewed yet) to 6 (see srs.ts)
  lapses?: number // how many times it was forgotten after being remembered
  due_at?: string // when it is due next
}
export type NewWord = { word: string; pos: string; level: Level; definition?: string; example?: string; image_key?: string }
export type ImportReport = { added: number; existing: number; skipped: { row: number; word: string; reason: string }[] }
/** A word of the app dictionary (the shared list) as the search shows it. */
export type DictionaryWord = { id: number; word: string; pos: string; level: Level | '' /* '' = no CEFR level */; /** the level is an estimate (the word has none of its own) */ level_estimated?: boolean; level_source?: string; phonetic: string | null; definition: string; /** the meaning in Vietnamese, shown first; null until it has been made */ definition_vi?: string | null; example: string; image: string | null; in_my_list: boolean; /** what the learner chose when they added it: the meanings kept (null: all) and their own wording of the definition and the example */ my_senses?: number[] | null; my_definition?: string | null; my_example?: string | null; my_pos?: string | null; my_level?: string | null; my_image?: string | null }
/** A word set (Vocabulary > Word sets): how many of its words the learner has put on their list, said they know, or has still to see. */
export type PackSummary = { id: string; set: string; part: number; parts: number; title: string; title_vi: string; description: string; description_vi: string; source: string; license: string; url: string; total: number; added: number; known: number; left: number; /** a themed set's icon (Phosphor name) */ icon?: string | null; /** a themed set's levels, "A1-A2" */ band?: string | null; /** the first words of the package */ sample?: string[] }
/** A set and the next word in it (null when the learner has been through it). */
export type PackCard = { pack: PackSummary; word: DictionaryWord | null }
/** How many of the words added lately have a picture (what the bell reports first). */
export type PictureProgress = { days: number; recent: number; recent_with_picture: number; total: number; with_picture: number; words: { id: number; word: string; pos: string; has_picture: boolean }[] }
/** One word of a set with where the learner stands: in their list, known, or still to see. */
export type PackWord = { id: number; word: string; pos: string; level: Level; status: 'added' | 'known' | 'todo' }
export type DictionaryPage = { total: number; /** how the words were found: by the word itself or by their Vietnamese meaning (a Vietnamese search) */ matched?: 'word' | 'meaning'; items: DictionaryWord[] }
/** A picture found on the web for a word, to choose from. */
/** What one picture source did in a search: the pictures it gave, or the error it had (`search_quota`, `search_failed`). */
export type PictureSource = { source: string; found: number; error: string }
export type PictureCandidate = { url: string; thumb: string; title: string; page: string; credit: string; width: number | null; height: number | null }
/** Today's word reviews against the daily goal, and the streak of days that reached it. */
export type VocabProgress = { goal: number; today: number; done: boolean; streak: number; longest: number; at_risk: boolean; week: { date: string; day: string; reviews: number; met: boolean }[] }
export type VocabList = { due_now: number; learned: number; images_enabled?: boolean; picture_search?: boolean; words: VocabWord[] }

export type Progress = {
  levels: { level: Level; /** the number of words known where the level starts (the same as the vocabulary test) */ words_from: number; state: 'done' | 'current' | 'locked'; percent: number }[]
  week: { date: string; day: string; minutes: number }[]
  history: { id: string; title: string; ended_at: string; score: number | null }[]
}

export type BadgeInfo = { id: string; target: number; progress: number; earned: boolean; earned_at: string | null }
export type XpLevel = { level: number; xp: number; into: number; need: number }
export type Achievements = {
  xp: number
  /** the XP level (not the CEFR level); missing in the offline demo */
  xp_level?: XpLevel
  streak: { current: number; longest: number }
  totals: { sessions: number; minutes: number; words_learned: number; best_score: number }
  /** the last 12 weeks, oldest first */
  calendar: { date: string; minutes: number }[]
  badges: BadgeInfo[]
  /** badges earned since the last visit */
  new_badges: string[]
}

/** Whether the language model (Gemini) is set up and answered last time. `detail` says why not: `no_key`, or the reason a call failed. */
export type LlmStatus = { configured: boolean; ok: boolean; model: string; detail: string }

/** The learner's "find pictures" run: what it is doing, and how many words a new run would work on (`waiting`). */
export type FindPicturesStatus = { running: boolean; busy: boolean; total: number; done: number; found: number; no_match: number; stopped: string; finished_at: string | null; waiting: number; available: boolean }

/** The AI pronunciation coach. A sound of English (American IPA) with example words and a tip. */
export type PronSound = { ipa: string; kind: 'vowel' | 'consonant'; examples: { word: string; ipa: string | null }[]; tip_vi: string; tip_en: string }
/** A word learners often find hard, with its IPA and what to look out for. */
export type PronWord = { word: string; ipa: string | null; focus: string }
export type PronWordScore = { word: string; score: number; ipa: string; said: string; problem: string; tip: string }
/** How a recording was scored: `overall` and each word's score, what was heard, the sounds to work on, a summary and what to practise next. */
export type PronAssessment = { heard: string; overall: number; words: PronWordScore[]; sounds: { ipa: string; note: string }[]; summary: string; practice: string }
export type PronResult = { assessment: PronAssessment; best: number; tries: number }
/** The best score and the number of tries for each thing practised, newest first. */
export type PronProgress = { items: { target: string; best: number; tries: number; last_at: string }[]; average: number | null }

/** Bilingual reading. A card in the list of articles: its level, minutes and how many words in it are worth adding for this learner. */
export type NewsCard = { id: number; title: string; title_vi: string | null; summary: string; kind: 'full' | 'brief'; topic: string; source: string; source_name: string; published_at: string; image: string | null; level: Level; minutes: number; words: number; new_words: number; translated: boolean; has_body: boolean }
export type NewsTopic = { id: string; en: string; vi: string }
export type NewsList = { items: NewsCard[]; more: boolean; topics: string[]; mine: string[]; refreshing: boolean }
/** A word worth adding, with where it occurs: `forms` are its spellings in the article, to mark. */
export type NewsWord = DictionaryWord & { times: number; forms: string[] }
export type NewsArticle = NewsCard & { paragraphs: string[]; translation: { title: string; summary: string; paragraphs: string[]; model?: string } | null; translating: boolean; translation_error: string | null; can_read_full: boolean; author: string | null; url: string; license: string; license_url: string; suggested: NewsWord[] }
export type NewsQuery = { topics?: string; levels?: string[]; maxMinutes?: number; kind?: '' | 'full' | 'brief'; offset?: number }

/** Where the learner's words are in the six memory levels and when they come due. */
export type VocabSchedule = { total: number; due_now: number; new: number; learned: number; levels: { level: number; wait_hours: number; count: number }[]; forecast: { date: string; count: number }[]; next_due_at: string | null }

/** One saved conversation with the chat assistant. */
export type AssistantChatSummary = { id: string; title: string; updated_at: string; messages: number }
export type AssistantChat = { id: string; title: string; updated_at: string; messages: { role: 'user' | 'assistant'; text: string }[] }

export type PathTask =
  | { kind: 'review'; count: number; target: number; minutes: number; done: boolean }
  | { kind: 'speak'; scenario_id: string; title: string; minutes: number; done: boolean }
  | { kind: 'pronounce'; target: string; minutes: number; done: boolean }
  | { kind: 'read'; minutes: number; done: null }
export type PathStage = {
  level: Level
  title: string
  focus: string
  tips: string[]
  weeks: number
  state: 'done' | 'current' | 'upcoming'
  percent: number
  scenarios: { id: string; title: string; done: boolean }[]
}
/** The learner's personal path to the level they want, with today's tasks. */
export type LearningPath = {
  target_level: Level
  start_level: Level
  minutes: number
  source: 'rules' | 'llm'
  summary: string
  coach_note: string
  weeks: number
  stages: PathStage[]
  reached: boolean
  updated_at: string
  today: PathTask[]
}

/** One time the learner took the vocabulary-size test. */
export type VocabTestResult = { id: number; size: number; low: number; high: number; level: Level; reliable: boolean; quick: boolean; taken_at: string }
export type VocabTestInfo = { results: VocabTestResult[]; levels: { level: Level; from: number }[]; available: boolean }
export type VocabTestDone = { result: VocabTestResult; capped: boolean; learn: DictionaryWord[] }

/** What the flag button sends, and what the admin pages show of it (a learner is a first name, a level and a kind of account only). */
export type FeedbackCategory = 'bug' | 'idea' | 'other'
export type FeedbackStatus = 'new' | 'read' | 'done'
export type AdminPerson = { ref: string; name: string; email: string; level: string; kind: 'google' | 'password' | 'guest' | 'deleted' }
export type AdminFeedback = { id: number; person: AdminPerson; category: FeedbackCategory; message: string; page: string; version: string; status: FeedbackStatus; created_at: string; images: string[] }
export type AdminFeedbackPage = { total: number; counts: Record<FeedbackStatus, number>; items: AdminFeedback[] }
export type AdminUserRow = AdminPerson & { id: string; joined: string; last_active: string; words: number; disabled: boolean; premium_until: string | null; protected: boolean } // protected: an admin, whom no admin can change here
export type AdminLogItem = { admin: string; action: 'rename' | 'level' | 'suspend' | 'restore' | 'delete' | 'key_set' | 'key_clear' | 'key_view' | 'redeploy' | 'voice_set' | 'voice_clear' | 'premium_grant' | 'premium_revoke' | 'order_check' | 'scenario_add' | 'scenario_edit' | 'scenario_hide' | 'scenario_show' | 'scenario_delete' | 'word_add' | 'word_edit' | 'word_delete' | 'question_add' | 'question_edit' | 'question_hide' | 'question_show' | 'question_delete' | 'persona_add' | 'persona_edit' | 'persona_publish' | 'persona_unpublish' | 'persona_delete' | 'news_hide' | 'news_show'; target: string; detail: string; at: string }
/** One API key on the keys page. The server never sends a value: only whether it is set, where it comes from and its last characters. */
export type AdminKey = { name: string; group: string; label: string; set: boolean; source: 'admin' | 'env' | 'none'; last4: string; updated_at: string | null; custom: boolean; ignored: boolean; revealable: boolean }
export type AdminKeys = { enabled: boolean; redeploy: boolean; items: AdminKey[] }
/** A teacher on the voices page: which voice reads it (its own uploaded clip, the default voice or none) and the clip's details. */
export type AdminTeacherVoice = {
  id: string; name: string; gender: string; age_band: string; status: string; description_vi: string | null
  source: 'own' | 'default' | 'none'
  clip: { type: string; size: number; text?: string; updated_at: string } | null
}
/** What is set up for the teachers' voices: the service (TTS_URL), the bucket (R2) and a default voice. */
export type AdminTeacherVoices = { service: boolean; storage: boolean; default_voice: boolean; items: AdminTeacherVoice[] }
export type AdminKeysSaved = AdminKeys & { saved?: string[]; cleared?: string; deploy: 'started' | 'cooldown' | 'not_configured' | 'rejected' | 'failed' }
export type AdminOverview = { users: number; kinds: { google: number; password: number; guest: number }; new_7d: number; active_7d: number; feedback_new: number; feedback_total: number; /** the last 30 days, oldest first */ days?: AdminDay[]; premium?: number; paid_30d?: { orders: number; amount: number } }
export type AdminOrderStatus = 'pending' | 'paid' | 'cancelled' | 'expired'
export type AdminOrder = { code: string; person: AdminPerson; product: string; amount: number; premium_days: number; status: AdminOrderStatus; created_at: string; paid_at: string | null }
export type AdminOrderPage = { total: number; items: AdminOrder[] }
export type AdminScenarioInput = { title: string; level: Level; minutes: number; description: string; goal: string; opener: string; targets: string[]; replies: string[]; title_vi: string; description_vi: string; goal_vi: string }
export type AdminScenario = AdminScenarioInput & { id: string; active: boolean; sessions: number; builtin: boolean }
export type AdminWordInput = { word: string; pos: string; level: string; phonetic: string; definition: string; definition_vi: string; example: string }
export type AdminWord = AdminWordInput & { id: number; learners: number; builtin: boolean }
export type AdminWordPage = { total: number; items: AdminWord[] }
export type AdminQuestionInput = { level: Level; prompt: string; options: string[]; answer: number }
export type AdminQuestion = AdminQuestionInput & { id: number; active: boolean; builtin: boolean }
export type AdminPersonaInput = { name: string; gender: 'female' | 'male'; age_band: 'under_18' | 'adult' | 'senior' | 'unknown'; personality: string; description_vi: string; switch_greeting: string; address: Record<string, { teacher: string; learner: string }>; fillers: Record<string, string[]> }
export type AdminPersonaProfile = AdminPersonaInput & { id: string; status: 'draft' | 'review' | 'published'; default: boolean; added_here: boolean; chats: number; learners: number }
export type AdminArticle = { id: number; title: string; summary: string; source_name: string; url: string; level: string; published_at: string; hidden: boolean }
export type AdminArticlePage = { total: number; items: AdminArticle[] }
export type AdminDay = { day: string; joined: number; active: number; minutes: number; reviews: number }
export type AdminLogPage = { total: number; items: AdminLogItem[] }

/** Someone in the arena, as others see them: never an email. */
export type ArenaPerson = { id: string; name: string; avatar: string | null; frame: string; level: Level | ''; xp_level?: number }
export type ArenaFriend = ArenaPerson & { friendship: number; at?: string }
export type DuelQuestionShown = { index: number; kind: 'meaning' | 'word' | 'listen'; prompt?: string; say?: string; options: string[]; seconds: number; ms_left: number }
export type DuelAnswer = { choice: number | null; ms: number; correct: boolean; points: number }
export type ArenaDuel = {
  id: number
  status: 'draft' | 'waiting' | 'done' | 'declined' | 'expired'
  /** I sent the challenge */
  mine: boolean
  other: ArenaPerson
  source: string
  created_at: string
  expires_at: string | null
  my_score: number | null
  played: boolean
  their_played: boolean
  their_score: number | null
  result: 'win' | 'loss' | 'draw' | null
  questions?: { kind: DuelQuestionShown['kind']; prompt: string; options: string[]; answer: number; word: string }[]
  my_answers?: DuelAnswer[]
  their_answers?: DuelAnswer[]
}
export type ArenaInfo = {
  code: string
  me: ArenaPerson & { xp: XpLevel; week_xp: number; record: { wins: number; losses: number; draws: number }; board_hidden: boolean }
  friends: ArenaFriend[]
  requests_in: ArenaFriend[]
  requests_out: ArenaFriend[]
  duels: ArenaDuel[]
  sources: { levels: Level[]; sets: { id: string; title: string; title_vi: string }[] }
}
export type BoardBy = 'week' | 'total' | 'streak' | 'wins'
export type BoardRow = ArenaPerson & { value: number; me: boolean; rank: number }
export type BoardInfo = { by: BoardBy; rows: BoardRow[]; last_week?: (ArenaPerson & { value: number }) | null }
export type DuelStep = { done: false; question: DuelQuestionShown; score: number; total: number } | { done: true; duel: ArenaDuel }
export type DuelAnswerResult = { correct: boolean; answer: number; points: number; score: number; done: boolean; duel?: ArenaDuel }
export type ArenaInbox = { requests: { friendship: number; name: string }[]; to_play: { id: number; name: string }[]; results: { id: number; name: string; result: 'win' | 'loss' | 'draw' }[] }

/** Paying with PayOS (api/app/routers/billing.py). Amounts are VND. */
export type OrderStatus = 'pending' | 'paid' | 'cancelled' | 'expired'
export interface BillingProduct { id: string; name: string; amount: number; days: number }
export interface BillingOrder { code: number; product: string; amount: number; premium_days: number; status: OrderStatus; created_at: string; paid_at: string | null }
export type FreeUse = { used: number; limit: number }
export interface BillingInfo { enabled: boolean; account: boolean; premium: boolean; /** Premium comes with the admin role: nothing to buy */ admin?: boolean; premium_until: string | null; limits: { speak: FreeUse; pron: FreeUse; assistant: FreeUse; newword: FreeUse } | null; products: BillingProduct[]; orders: BillingOrder[] }
export interface BillingOrderState { order: BillingOrder; premium: boolean; premium_until: string | null }

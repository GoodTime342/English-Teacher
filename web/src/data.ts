export type Level = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2'
export const LEVELS: Level[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']
export const LEVEL_WORDS = ['500 words', '1,000', '2,000', '4,000', '8,000', '16,000']

export type Scenario = {
  id: string
  title: string
  level: Level
  time: string
  desc: string
  words: number
  goal: string
  targets: string[]
  opener: string
  /** Teacher lines used by demo mode when you type instead of speak. */
  replies?: string[]
}

// Placeholder content until the level-tagged scenario data (Cornell / DailyDialog based) is ready.
export const SCENARIOS: Scenario[] = [
  { id: 'cafe', title: 'Ordering at a café', level: 'B1', time: '8 min', desc: 'Polite requests and small talk with a barista.', words: 12, goal: 'Order a drink and a snack, and ask for a refill.', targets: ['would like', 'to go', 'refill', 'receipt'], opener: 'Hi! Welcome to Blue Door Café. What can I get for you today?', replies: ['Of course. What size would you like, and is that for here or to go?', 'Good choice. Would you like anything to eat with it?', 'One croissant, coming up. Anything else, or shall I ring you up?', 'That comes to six fifty. Do you need a receipt?', 'Have a great evening! Come back soon!'] },
  { id: 'intro', title: 'Introducing yourself', level: 'A1', time: '5 min', desc: 'Name, job, hometown and hobbies.', words: 10, goal: 'Introduce yourself in four sentences.', targets: ['from', 'work as', 'enjoy', 'nice to meet you'], opener: "Hi! I'm Emma, your English teacher. What's your name, and where are you from?" },
  { id: 'directions', title: 'Asking for directions', level: 'A2', time: '6 min', desc: 'Find a station, a bank or a pharmacy.', words: 14, goal: 'Ask the way and repeat the directions back.', targets: ['turn left', 'straight', 'block', 'opposite'], opener: 'You look a little lost. Can I help you find somewhere?' },
  { id: 'interview', title: 'Job interview', level: 'B2', time: '12 min', desc: 'Talk about experience, strengths and goals.', words: 18, goal: 'Answer three common interview questions.', targets: ['responsible for', 'achieve', 'strength', 'deadline'], opener: 'Thanks for coming in. Could you start by telling me about yourself?' },
  { id: 'hotel', title: 'Booking a hotel room', level: 'B1', time: '8 min', desc: 'Dates, prices and special requests.', words: 13, goal: 'Reserve a room for two nights.', targets: ['reservation', 'available', 'rate', 'check out'], opener: 'Good afternoon, Grand Hotel. How can I help you today?' },
  { id: 'remote', title: 'Debating remote work', level: 'C1', time: '15 min', desc: 'Defend a position and respond to counterpoints.', words: 22, goal: 'Argue one side for five minutes.', targets: ['flexibility', 'on the other hand', 'productivity', 'whereas'], opener: "Let's debate: should remote work be the default? Give me your opening argument." },
]

export const GENERIC_REPLIES = ['Interesting! Tell me a little more.', 'I see. Can you give me an example?', 'Good. And how do you feel about that?', "Nice. What would you say next?", "Great job today! Let's wrap up when you're ready."]

export const QUESTIONS = [
  { q: 'She ___ to the market every Saturday.', o: ['go', 'goes', 'going', 'gone'], a: 1 },
  { q: 'If I ___ more time, I would learn another language.', o: ['have', 'had', 'will have', 'am having'], a: 1 },
  { q: 'Choose the closest meaning of "reluctant".', o: ['eager', 'unwilling', 'careless', 'curious'], a: 1 },
  { q: 'By the time we arrived, the film ___.', o: ['already started', 'has already started', 'had already started', 'was already start'], a: 2 },
]

export const GOALS = [
  { icon: 'ph-briefcase', t: 'Work and career', d: 'Meetings, interviews, presentations' },
  { icon: 'ph-airplane-tilt', t: 'Travel', d: 'Hotels, transport, ordering food' },
  { icon: 'ph-graduation-cap', t: 'Study or exams', d: 'Academic speaking and IELTS-style practice' },
  { icon: 'ph-users-three', t: 'Everyday conversation', d: 'Friends, neighbours, small talk' },
]

/** Demo-mode grammar rules; the real backend will return corrections itself. */
export const RULES: [RegExp, string, string][] = [
  [/\bi want\b/i, "I'd like", 'Use "would like" to sound polite when ordering.'],
  [/\bi am agree\b/i, 'I agree', '"Agree" is a verb, so it does not need "am".'],
  [/\bmore better\b/i, 'better', '"Better" is already comparative.'],
  [/\bi go (to .+ )?yesterday\b/i, 'I went', 'Use the past tense for finished events.'],
]

export const VOCAB = [
  { w: 'refill', ph: '/ˈriːfɪl/', level: 'B1', d: 'Another serving of the same drink.', ex: 'Could I get a refill, please?' },
  { w: 'receipt', ph: '/rɪˈsiːt/', level: 'A2', d: 'A paper showing what you paid.', ex: 'Do you need a receipt?' },
  { w: 'reluctant', ph: '/rɪˈlʌktənt/', level: 'B2', d: 'Not willing to do something.', ex: 'She was reluctant to leave.' },
  { w: 'deadline', ph: '/ˈdedlaɪn/', level: 'B1', d: 'The latest time to finish something.', ex: 'The deadline is Friday.' },
  { w: 'flexibility', ph: '/ˌfleksəˈbɪləti/', level: 'B2', d: 'Ability to change easily.', ex: 'Remote work gives me flexibility.' },
]

export function levelFromScore(score: number): [Level, string] {
  return score >= 4 ? ['B2', 'Upper intermediate'] : score >= 2 ? ['B1', 'Intermediate'] : ['A2', 'Elementary']
}

export type ChatMsg = { who: 'ai' | 'me'; text: string; fix?: { wrong: string; right: string; why: string } }

export function checkGrammar(text: string): ChatMsg['fix'] | undefined {
  const r = RULES.find((x) => x[0].test(text))
  return r && { wrong: text.match(r[0])![0], right: r[1], why: r[2] }
}

// Bundled content for the offline fallback (used when the API isn't reachable) and for demo-mode chat.
import type { Fix, Question, Scenario } from './types'

/** `t` is the English label that gets saved as the learner's goal; `key` picks the translated text to show. */
export const GOALS = [
  { key: 'work', icon: 'ph-briefcase', t: 'Work and career' },
  { key: 'travel', icon: 'ph-airplane-tilt', t: 'Travel' },
  { key: 'study', icon: 'ph-graduation-cap', t: 'Study or exams' },
  { key: 'daily', icon: 'ph-users-three', t: 'Everyday conversation' },
  { key: 'media', icon: 'ph-film-strip', t: 'Films, music and books' },
] as const


/** Demo-mode grammar rules for typed messages; with the API running, corrections come from the analysis. */
const RULES: [RegExp, string, { en: string; vi: string }][] = [
  [/\bi want\b/i, "I'd like", { en: 'Use "would like" to sound polite when ordering.', vi: 'Dùng "would like" để nghe lịch sự hơn khi gọi món.' }],
  [/\bi am agree\b/i, 'I agree', { en: '"Agree" is a verb, so it does not need "am".', vi: '"Agree" đã là động từ nên không cần "am".' }],
  [/\bmore better\b/i, 'better', { en: '"Better" is already comparative.', vi: '"Better" đã là dạng so sánh hơn rồi.' }],
  [/\bi go (to .+ )?yesterday\b/i, 'I went', { en: 'Use the past tense for finished events.', vi: 'Dùng thì quá khứ cho việc đã xảy ra.' }],
]

export function checkGrammar(text: string, lang: 'en' | 'vi' = 'en'): Fix | undefined {
  const r = RULES.find((x) => x[0].test(text))
  return r && { wrong: text.match(r[0])![0], right: r[1], why: r[2][lang] }
}

export const OFFLINE_SCENARIOS: Scenario[] = [
  { id: 'cafe', title: 'Ordering at a café', level: 'B1', minutes: 8, description: 'Polite requests and small talk with a barista.', goal: 'Order a drink and a snack, and ask for a refill.', opener: 'Hi! Welcome to Blue Door Café. What can I get for you today?', targets: ['would like', 'to go', 'refill', 'receipt'], i18n: { vi: { title: 'Gọi đồ ở quán cà phê', description: 'Cách nhờ lịch sự và trò chuyện ngắn với nhân viên pha chế.', goal: 'Gọi một đồ uống và một món ăn nhẹ, rồi xin thêm một lượt nước.' } }, replies: ['Of course. What size would you like, and is that for here or to go?', 'Good choice. Would you like anything to eat with it?', 'One croissant, coming up. Anything else, or shall I ring you up?', 'That comes to six fifty. Do you need a receipt?', 'Have a great evening! Come back soon!'] },
  { id: 'intro', title: 'Introducing yourself', level: 'A1', minutes: 5, description: 'Name, job, hometown and hobbies.', goal: 'Introduce yourself in four sentences.', opener: "Hi! I'm Emma, your English teacher. What's your name, and where are you from?", targets: ['from', 'work as', 'enjoy', 'nice to meet you'], i18n: { vi: { title: 'Giới thiệu bản thân', description: 'Tên, nghề nghiệp, quê quán và sở thích.', goal: 'Giới thiệu bản thân trong bốn câu.' } } },
  { id: 'directions', title: 'Asking for directions', level: 'A2', minutes: 6, description: 'Find a station, a bank or a pharmacy.', goal: 'Ask the way and repeat the directions back.', opener: 'You look a little lost. Can I help you find somewhere?', targets: ['turn left', 'straight', 'block', 'opposite'], i18n: { vi: { title: 'Hỏi đường', description: 'Tìm một ga tàu, ngân hàng hoặc hiệu thuốc.', goal: 'Hỏi đường rồi nhắc lại chỉ dẫn để kiểm tra.' } } },
  { id: 'interview', title: 'Job interview', level: 'B2', minutes: 12, description: 'Talk about experience, strengths and goals.', goal: 'Answer three common interview questions.', opener: 'Thanks for coming in. Could you start by telling me about yourself?', targets: ['responsible for', 'achieve', 'strength', 'deadline'], i18n: { vi: { title: 'Phỏng vấn xin việc', description: 'Nói về kinh nghiệm, điểm mạnh và mục tiêu.', goal: 'Trả lời ba câu hỏi phỏng vấn thường gặp.' } } },
  { id: 'hotel', title: 'Booking a hotel room', level: 'B1', minutes: 8, description: 'Dates, prices and special requests.', goal: 'Reserve a room for two nights.', opener: 'Good afternoon, Grand Hotel. How can I help you today?', targets: ['reservation', 'available', 'rate', 'check out'], i18n: { vi: { title: 'Đặt phòng khách sạn', description: 'Ngày ở, giá phòng và các yêu cầu đặc biệt.', goal: 'Đặt một phòng cho hai đêm.' } } },
  { id: 'remote', title: 'Debating remote work', level: 'C1', minutes: 15, description: 'Defend a position and respond to counterpoints.', goal: 'Argue one side for five minutes.', opener: "Let's debate: should remote work be the default? Give me your opening argument.", targets: ['flexibility', 'on the other hand', 'productivity', 'whereas'], i18n: { vi: { title: 'Tranh luận về làm việc từ xa', description: 'Bảo vệ một quan điểm và đáp lại phản biện.', goal: 'Bảo vệ một phía trong năm phút.' } } },
]

export const OFFLINE_QUESTIONS: (Question & { answer: number })[] = [
  { id: 1, prompt: 'She ___ to the market every Saturday.', options: ['go', 'goes', 'going', 'gone'], answer: 1 },
  { id: 2, prompt: 'If I ___ more time, I would learn another language.', options: ['have', 'had', 'will have', 'am having'], answer: 1 },
  { id: 3, prompt: 'Choose the closest meaning of "reluctant".', options: ['eager', 'unwilling', 'careless', 'curious'], answer: 1 },
  { id: 4, prompt: 'By the time we arrived, the film ___.', options: ['already started', 'has already started', 'had already started', 'was already start'], answer: 2 },
]

/** The offline demo's app dictionary: words the learner does not have yet (the five above are already on their list). */
export const OFFLINE_DICTIONARY: { id: number; word: string; pos: string; level: string; definition: string; definition_vi?: string; example: string }[] = [
  { id: 2001, word: 'run', pos: 'verb', level: 'A1', definition: 'To move quickly on foot.', definition_vi: 'chạy', example: 'I run every morning.' },
  { id: 2002, word: 'run', pos: 'noun', level: 'A1', definition: 'An act of running.', definition_vi: 'việc chạy bộ', example: 'We went for a run.' },
  { id: 2003, word: 'runner', pos: 'noun', level: 'A2', definition: 'A person who runs.', definition_vi: 'người chạy bộ', example: 'She is a fast runner.' },
  { id: 2004, word: 'running', pos: 'noun', level: 'A2', definition: 'The sport of moving fast on foot.', definition_vi: 'môn chạy bộ', example: 'Running keeps me fit.' },
  { id: 2005, word: 'runaway', pos: 'noun', level: 'B1', definition: 'A person who has left home without telling anyone.', definition_vi: 'người bỏ nhà đi', example: 'The runaway was found safe.' },
  { id: 2006, word: 'runway', pos: 'noun', level: 'B1', definition: 'The long strip where planes take off and land.', definition_vi: 'đường băng', example: 'The plane waited on the runway.' },
  { id: 2007, word: 'rule', pos: 'noun', level: 'A1', definition: 'A statement of what you must or must not do.', definition_vi: 'quy tắc', example: 'Follow the rules.' },
  { id: 2008, word: 'ruler', pos: 'noun', level: 'A1', definition: 'A straight strip for measuring.', definition_vi: 'cái thước kẻ', example: 'Draw a line with a ruler.' },
  { id: 2009, word: 'rude', pos: 'adjective', level: 'A1', definition: 'Not polite.', definition_vi: 'thô lỗ, bất lịch sự', example: 'It is rude to interrupt.' },
  { id: 2010, word: 'rural', pos: 'adjective', level: 'B2', definition: 'Of the countryside.', definition_vi: 'thuộc nông thôn', example: 'They live in a rural area.' },
  { id: 2011, word: 'rubbish', pos: 'noun', level: 'B1', definition: 'Things you throw away.', definition_vi: 'rác', example: 'Put the rubbish in the bin.' },
  { id: 2012, word: 'rugby', pos: 'noun', level: 'A2', definition: 'A team sport played with an oval ball.', definition_vi: 'bóng bầu dục', example: 'He plays rugby on Saturdays.' },
  { id: 2013, word: 'sprint', pos: 'noun', level: 'B2', definition: 'A short race run at full speed.', definition_vi: 'cuộc chạy nước rút', example: 'She won the 100 metre sprint.' },
  { id: 2014, word: 'spring', pos: 'noun', level: 'A1', definition: 'The season after winter.', definition_vi: 'mùa xuân', example: 'Flowers grow in spring.' },
  { id: 2015, word: 'spread', pos: 'verb', level: 'B2', definition: 'To cover a larger area.', definition_vi: 'lan rộng', example: 'The news spread quickly.' },
  { id: 2016, word: 'receive', pos: 'verb', level: 'A1', definition: 'To get something that is sent or given.', definition_vi: 'nhận', example: 'I received your letter.' },
  { id: 2017, word: 'recipe', pos: 'noun', level: 'A2', definition: 'Instructions for cooking a dish.', definition_vi: 'công thức nấu ăn', example: 'I followed the recipe.' },
  { id: 2018, word: 'reception', pos: 'noun', level: 'B1', definition: 'The desk where guests arrive and check in.', definition_vi: 'quầy lễ tân', example: 'Ask at reception.' },
]

export const OFFLINE_VOCAB = [
  { id: 1, word: 'refill', pos: 'noun', level: 'B1', phonetic: '/ˈriːfɪl/', definition: 'Another serving of the same drink.', example: 'Could I get a refill, please?' },
  { id: 2, word: 'receipt', pos: 'noun', level: 'A2', phonetic: '/rɪˈsiːt/', definition: 'A paper showing what you paid.', example: 'Do you need a receipt?' },
  { id: 3, word: 'reluctant', pos: 'adjective', level: 'B2', phonetic: '/rɪˈlʌktənt/', definition: 'Not willing to do something.', example: 'She was reluctant to leave.' },
  { id: 4, word: 'deadline', pos: 'noun', level: 'B1', phonetic: '/ˈdedlaɪn/', definition: 'The latest time to finish something.', example: 'The deadline is Friday.' },
  { id: 5, word: 'flexibility', pos: 'noun', level: 'B2', phonetic: '/ˌfleksəˈbɪləti/', definition: 'Ability to change easily.', example: 'Remote work gives me flexibility.' },
] as const

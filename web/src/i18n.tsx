import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Level, Scenario } from './types'

export type Lang = 'en' | 'vi'
const STORAGE_KEY = 'talkwise.lang'

/** The language the learner picked on this device, if any. */
export function storedLang(): Lang | null {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    return v === 'en' || v === 'vi' ? v : null
  } catch {
    return null
  }
}

const detect = (): Lang => storedLang() ?? (navigator.language?.toLowerCase().startsWith('vi') ? 'vi' : 'en')

/** The API stores the interface language as a readable word. */
export const toApiLang = (l: Lang) => (l === 'vi' ? 'Vietnamese' : 'English')
export const fromApiLang = (v: string | undefined): Lang | null => (v === 'Vietnamese' ? 'vi' : v === 'English' ? 'en' : null)

const en = {
  // common
  'common.loading': 'Loading…',
  'common.couldNotLoad': 'Could not load: {msg}',
  'common.tryAgain': 'Try again',
  'common.back': 'Back',
  'common.continue': 'Continue',
  'common.learner': 'Learner',
  'common.levelLabel': 'Level {level}',
  'common.offline': 'offline demo',
  'common.min': '{n} min',
  'common.logout': 'Log out',
  'nav.home': 'Home',
  'nav.scenarios': 'Scenarios',
  'nav.vocabulary': 'Vocabulary',
  'nav.progress': 'Progress',
  'nav.settings': 'Settings',
  // login
  'login.welcome': 'Welcome back',
  'login.createTitle': 'Create your account',
  'login.sub': 'Practise English one-on-one with Emma, your AI teacher.',
  'login.name': 'Your name',
  'login.email': 'Email',
  'login.password': 'Password',
  'login.submitLogin': 'Log in',
  'login.submitSignup': 'Sign up',
  'login.guest': 'Continue as guest',
  'login.or': 'or',
  'login.noAccount': 'New here?',
  'login.haveAccount': 'Already have an account?',
  'login.signupLink': 'Sign up',
  'login.loginLink': 'Log in',
  'login.demoNote': 'Demo login: any valid email and a password of 6 or more characters works. Nothing is checked or stored on a server.',
  'login.errEmail': 'Enter a valid email address.',
  'login.errPassword': 'Use at least 6 characters.',
  'login.errName': 'Enter your name.',
  'login.showPw': 'Show password',
  'login.hidePw': 'Hide password',
  // onboarding
  'ob.welcome': 'Welcome',
  'ob.headline': 'Speak English with a teacher who is always available.',
  'ob.intro': 'Practise one-on-one with Emma, your AI teacher. No audience, no pressure, any time of day. First, a few questions to find your level.',
  'ob.nameLabel': 'What should Emma call you?',
  'ob.goalKicker': 'Your goal',
  'ob.goalTitle': 'Why are you learning English?',
  'ob.placement': 'Placement · {n} of {total}',
  'ob.levelKicker': 'Your starting level',
  'ob.levelText': 'You answered {score} of {total} correctly. Emma will start with {level} scenarios and vocabulary, and adjust as you speak. You can retake this at any time.',
  'ob.toDashboard': 'Go to dashboard',
  'goal.work.t': 'Work and career',
  'goal.work.d': 'Meetings, interviews, presentations',
  'goal.travel.t': 'Travel',
  'goal.travel.d': 'Hotels, transport, ordering food',
  'goal.study.t': 'Study or exams',
  'goal.study.d': 'Academic speaking and IELTS-style practice',
  'goal.daily.t': 'Everyday conversation',
  'goal.daily.d': 'Friends, neighbours, small talk',
  // home
  'greet.morning': 'Good morning',
  'greet.afternoon': 'Good afternoon',
  'greet.evening': 'Good evening',
  'greet.there': 'there',
  'home.next': 'Next in your plan',
  'home.withEmma': 'with Emma, your AI teacher',
  'home.targets': 'Targets: {words}.',
  'home.start': 'Start speaking',
  'home.noScenarios': 'No scenarios available yet.',
  'home.levelProgress': 'Level progress',
  'home.toNext': '{pct}% to {level}',
  'home.topLevel': 'Top level',
  'home.streak': 'day streak',
  'home.learned': 'words learned',
  'daily.speak.t': 'Speak for {n} minutes',
  'daily.speak.s': '{v} of {t} min',
  'daily.review.t': 'Review {n} words',
  'daily.review.s': '{v} of {t} words',
  'daily.scenario.t': 'Finish one scenario',
  'daily.scenario.s': '{v} of {t}',
  'home.recommended': 'Recommended for {level}',
  'home.all': 'All scenarios',
  // scenarios
  'scen.kicker': 'Practice',
  'scen.title': 'Scenarios',
  'scen.sub': 'Scripts are matched to your level and vocabulary list.',
  'scen.all': 'All',
  'scen.none': 'No scenarios for {level} yet.',
  'scen.targetCount': '{n} target words',
  // chat
  'chat.connecting': 'Connecting…',
  'chat.analysing': 'Analysing your session…',
  'chat.listening': 'Listening to you…',
  'chat.speaking': 'Emma is speaking',
  'chat.idle': 'Emma is listening · {level}',
  'chat.end': 'End session',
  'chat.saving': 'Saving…',
  'chat.saveError': 'Could not save the session: {msg}',
  'chat.voiceOnly': 'Voice only. Tap the mic to speak',
  'chat.listeningPh': 'Listening…',
  'chat.typePh': 'Type, or tap the mic',
  'chat.send': 'Send',
  'chat.mic': 'Microphone',
  'chat.goal': 'Goal',
  'chat.targetWords': 'Target words',
  'chat.liveCorr': 'Live corrections',
  'chat.showCorr': 'Show during chat',
  'chat.hideCorr': 'Hidden until the end',
  'chat.hintBtn': 'Need a hint?',
  'chat.hint': 'Try: "{word}" in a full sentence.',
  'chat.info': 'Goal and target words',
  // summary
  'sum.kicker': 'Session summary · {title}',
  'sum.levelUp': 'Level up! {from} → {to}',
  'sum.time': 'session time',
  'sum.targetUsed': 'target words used',
  'sum.corrections': 'corrections',
  'sum.score': 'session score',
  'sum.fixTitle': 'Corrections to review',
  'sum.noFix': 'Nothing to fix this time.',
  'sum.targets': 'Target words',
  'sum.used': 'used',
  'sum.notYet': 'not yet',
  'sum.add': 'Add to review',
  'sum.llm': 'Analysed by Claude.',
  'sum.basic': 'Basic analysis. Connect an Anthropic key on the API for detailed feedback.',
  'sum.next': 'Next scenario',
  'sum.back': 'Back to dashboard',
  // vocabulary
  'vocab.kicker': 'Review · {n} due today',
  'vocab.title': 'Vocabulary',
  'vocab.caughtUp': 'All caught up',
  'vocab.caughtUpSub': 'No words are due right now. Practise a scenario to add more.',
  'vocab.noDef': 'No definition yet.',
  'vocab.show': 'Show meaning',
  'vocab.again': 'Again',
  'vocab.gotIt': 'Got it',
  'vocab.hear': 'Hear pronunciation',
  'vocab.word': 'Word',
  'vocab.level': 'Level',
  'vocab.status': 'Status',
  'vocab.learned': 'Learned',
  'vocab.due_now': 'Due now',
  'vocab.due_soon': 'Due soon',
  // progress
  'prog.kicker': 'History',
  'prog.title': 'Progress',
  'prog.cefr': 'CEFR level',
  'prog.minutes': 'Speaking minutes · last 7 days',
  'prog.conversation': 'Conversation',
  'prog.date': 'Date',
  'prog.score': 'Score',
  'prog.none': 'No sessions yet.',
  // settings
  'set.kicker': 'Profile',
  'set.title': 'Settings',
  'set.account': 'Account',
  'set.signedInAs': 'Signed in as {email}',
  'set.guest': 'Guest session',
  'set.teacher': 'AI teacher',
  'set.teacherSub': 'Voice and personality',
  'set.teacherVal': 'Emma · friendly',
  'set.pace': 'Speaking pace',
  'set.paceSub': 'How fast Emma talks',
  'set.language': 'Interface language',
  'set.languageSub': 'Menus, explanations and hints',
  'set.daily': 'Daily goal',
  'set.dailySub': 'Minutes of speaking per day',
  'set.voice': 'Voice',
  'set.voiceSub': 'English voices installed on this device',
  'set.voiceAuto': 'Automatic',
  'set.voiceNone': 'No English voices were found on this device.',
  'set.preview': 'Preview',
  'set.liveCorr': 'Live corrections',
  'set.liveCorrSub': 'Show fixes during the chat',
  'set.demo': 'Voice demo mode',
  'set.demoSub': 'Fake the voice bot in the browser',
  'set.offline': 'The API is not reachable, so you are using the offline demo. Nothing is saved.',
  'set.retake': 'Retake placement test',
  'pace.Slow': 'Slow',
  'pace.Normal': 'Normal',
  'pace.Fast': 'Fast',
  // CEFR level names
  'level.A1': 'Beginner',
  'level.A2': 'Elementary',
  'level.B1': 'Intermediate',
  'level.B2': 'Upper intermediate',
  'level.C1': 'Advanced',
  'level.C2': 'Proficient',
}

export type Key = keyof typeof en

// Typed as the same keys as English, so a missing translation fails the build.
const vi: Record<Key, string> = {
  'common.loading': 'Đang tải…',
  'common.couldNotLoad': 'Không tải được: {msg}',
  'common.tryAgain': 'Thử lại',
  'common.back': 'Quay lại',
  'common.continue': 'Tiếp tục',
  'common.learner': 'Học viên',
  'common.levelLabel': 'Trình độ {level}',
  'common.offline': 'bản demo ngoại tuyến',
  'common.min': '{n} phút',
  'common.logout': 'Đăng xuất',
  'nav.home': 'Trang chính',
  'nav.scenarios': 'Tình huống',
  'nav.vocabulary': 'Từ vựng',
  'nav.progress': 'Tiến độ',
  'nav.settings': 'Cài đặt',
  'login.welcome': 'Chào mừng bạn trở lại',
  'login.createTitle': 'Tạo tài khoản',
  'login.sub': 'Luyện nói tiếng Anh 1-1 với Emma, giáo viên AI của bạn.',
  'login.name': 'Tên của bạn',
  'login.email': 'Email',
  'login.password': 'Mật khẩu',
  'login.submitLogin': 'Đăng nhập',
  'login.submitSignup': 'Đăng ký',
  'login.guest': 'Dùng thử không cần tài khoản',
  'login.or': 'hoặc',
  'login.noAccount': 'Bạn chưa có tài khoản?',
  'login.haveAccount': 'Bạn đã có tài khoản?',
  'login.signupLink': 'Đăng ký',
  'login.loginLink': 'Đăng nhập',
  'login.demoNote': 'Đăng nhập thử: dùng email hợp lệ và mật khẩu từ 6 ký tự trở lên là được. Hệ thống không kiểm tra hay lưu gì trên máy chủ.',
  'login.errEmail': 'Hãy nhập một địa chỉ email hợp lệ.',
  'login.errPassword': 'Mật khẩu cần ít nhất 6 ký tự.',
  'login.errName': 'Hãy nhập tên của bạn.',
  'login.showPw': 'Hiện mật khẩu',
  'login.hidePw': 'Ẩn mật khẩu',
  'ob.welcome': 'Chào mừng',
  'ob.headline': 'Nói tiếng Anh cùng một giáo viên luôn sẵn sàng.',
  'ob.intro': 'Luyện nói 1-1 với Emma, giáo viên AI của bạn. Không có người nghe, không áp lực, lúc nào cũng được. Trước tiên, vài câu hỏi để tìm ra trình độ của bạn.',
  'ob.nameLabel': 'Emma nên gọi bạn là gì?',
  'ob.goalKicker': 'Mục tiêu của bạn',
  'ob.goalTitle': 'Vì sao bạn học tiếng Anh?',
  'ob.placement': 'Kiểm tra trình độ · {n}/{total}',
  'ob.levelKicker': 'Trình độ khởi đầu của bạn',
  'ob.levelText': 'Bạn trả lời đúng {score}/{total} câu. Emma sẽ bắt đầu với các tình huống và từ vựng {level}, rồi điều chỉnh theo cách bạn nói. Bạn có thể làm lại bài này bất cứ lúc nào.',
  'ob.toDashboard': 'Vào trang chính',
  'goal.work.t': 'Công việc và sự nghiệp',
  'goal.work.d': 'Họp, phỏng vấn, thuyết trình',
  'goal.travel.t': 'Du lịch',
  'goal.travel.d': 'Khách sạn, di chuyển, gọi món',
  'goal.study.t': 'Học tập hoặc thi cử',
  'goal.study.d': 'Nói học thuật và luyện theo kiểu IELTS',
  'goal.daily.t': 'Giao tiếp hằng ngày',
  'goal.daily.d': 'Bạn bè, hàng xóm, trò chuyện xã giao',
  'greet.morning': 'Chào buổi sáng',
  'greet.afternoon': 'Chào buổi chiều',
  'greet.evening': 'Chào buổi tối',
  'greet.there': 'bạn',
  'home.next': 'Tiếp theo trong kế hoạch',
  'home.withEmma': 'cùng Emma, giáo viên AI của bạn',
  'home.targets': 'Từ cần dùng: {words}.',
  'home.start': 'Bắt đầu nói',
  'home.noScenarios': 'Chưa có tình huống nào.',
  'home.levelProgress': 'Tiến độ trình độ',
  'home.toNext': '{pct}% tới {level}',
  'home.topLevel': 'Trình độ cao nhất',
  'home.streak': 'ngày liên tiếp',
  'home.learned': 'từ đã học',
  'daily.speak.t': 'Nói {n} phút',
  'daily.speak.s': '{v}/{t} phút',
  'daily.review.t': 'Ôn {n} từ',
  'daily.review.s': '{v}/{t} từ',
  'daily.scenario.t': 'Hoàn thành một tình huống',
  'daily.scenario.s': '{v}/{t}',
  'home.recommended': 'Gợi ý cho trình độ {level}',
  'home.all': 'Tất cả tình huống',
  'scen.kicker': 'Luyện tập',
  'scen.title': 'Tình huống',
  'scen.sub': 'Các kịch bản được chọn theo trình độ và danh sách từ vựng của bạn.',
  'scen.all': 'Tất cả',
  'scen.none': 'Chưa có tình huống cho {level}.',
  'scen.targetCount': '{n} từ cần dùng',
  'chat.connecting': 'Đang kết nối…',
  'chat.analysing': 'Đang phân tích buổi học…',
  'chat.listening': 'Đang nghe bạn nói…',
  'chat.speaking': 'Emma đang nói',
  'chat.idle': 'Emma đang lắng nghe · {level}',
  'chat.end': 'Kết thúc',
  'chat.saving': 'Đang lưu…',
  'chat.saveError': 'Không lưu được buổi học: {msg}',
  'chat.voiceOnly': 'Chỉ nói được. Bấm micro để nói',
  'chat.listeningPh': 'Đang nghe…',
  'chat.typePh': 'Gõ hoặc bấm micro',
  'chat.send': 'Gửi',
  'chat.mic': 'Micro',
  'chat.goal': 'Mục tiêu',
  'chat.targetWords': 'Từ cần dùng',
  'chat.liveCorr': 'Sửa lỗi ngay khi nói',
  'chat.showCorr': 'Hiện trong lúc trò chuyện',
  'chat.hideCorr': 'Ẩn đến khi kết thúc',
  'chat.hintBtn': 'Cần gợi ý?',
  'chat.hint': 'Hãy thử dùng "{word}" trong một câu hoàn chỉnh.',
  'chat.info': 'Mục tiêu và từ cần dùng',
  'sum.kicker': 'Tổng kết buổi học · {title}',
  'sum.levelUp': 'Lên cấp! {from} → {to}',
  'sum.time': 'thời gian học',
  'sum.targetUsed': 'từ mục tiêu đã dùng',
  'sum.corrections': 'lỗi đã sửa',
  'sum.score': 'điểm buổi học',
  'sum.fixTitle': 'Lỗi cần xem lại',
  'sum.noFix': 'Lần này không có lỗi nào cần sửa.',
  'sum.targets': 'Từ mục tiêu',
  'sum.used': 'đã dùng',
  'sum.notYet': 'chưa dùng',
  'sum.add': 'Thêm vào ôn tập',
  'sum.llm': 'Phân tích bởi Claude.',
  'sum.basic': 'Phân tích cơ bản. Thêm khóa Anthropic cho API để có nhận xét chi tiết hơn.',
  'sum.next': 'Tình huống tiếp theo',
  'sum.back': 'Về trang chính',
  'vocab.kicker': 'Ôn tập · {n} từ đến hạn hôm nay',
  'vocab.title': 'Từ vựng',
  'vocab.caughtUp': 'Bạn đã ôn xong',
  'vocab.caughtUpSub': 'Hiện chưa có từ nào đến hạn. Luyện một tình huống để có thêm từ.',
  'vocab.noDef': 'Chưa có định nghĩa.',
  'vocab.show': 'Xem nghĩa',
  'vocab.again': 'Học lại',
  'vocab.gotIt': 'Đã nhớ',
  'vocab.hear': 'Nghe phát âm',
  'vocab.word': 'Từ',
  'vocab.level': 'Trình độ',
  'vocab.status': 'Trạng thái',
  'vocab.learned': 'Đã thuộc',
  'vocab.due_now': 'Đến hạn',
  'vocab.due_soon': 'Sắp đến hạn',
  'prog.kicker': 'Lịch sử',
  'prog.title': 'Tiến độ',
  'prog.cefr': 'Trình độ CEFR',
  'prog.minutes': 'Số phút nói · 7 ngày qua',
  'prog.conversation': 'Hội thoại',
  'prog.date': 'Ngày',
  'prog.score': 'Điểm',
  'prog.none': 'Chưa có buổi học nào.',
  'set.kicker': 'Hồ sơ',
  'set.title': 'Cài đặt',
  'set.account': 'Tài khoản',
  'set.signedInAs': 'Đang đăng nhập bằng {email}',
  'set.guest': 'Phiên dùng thử',
  'set.teacher': 'Giáo viên AI',
  'set.teacherSub': 'Giọng nói và tính cách',
  'set.teacherVal': 'Emma · thân thiện',
  'set.pace': 'Tốc độ nói',
  'set.paceSub': 'Emma nói nhanh hay chậm',
  'set.language': 'Ngôn ngữ giao diện',
  'set.languageSub': 'Menu, giải thích và gợi ý',
  'set.daily': 'Mục tiêu mỗi ngày',
  'set.dailySub': 'Số phút nói mỗi ngày',
  'set.voice': 'Giọng đọc',
  'set.voiceSub': 'Các giọng tiếng Anh có trên thiết bị này',
  'set.voiceAuto': 'Tự động',
  'set.voiceNone': 'Không tìm thấy giọng tiếng Anh nào trên thiết bị này.',
  'set.preview': 'Nghe thử',
  'set.liveCorr': 'Sửa lỗi ngay khi nói',
  'set.liveCorrSub': 'Hiện chỗ sửa trong lúc trò chuyện',
  'set.demo': 'Chế độ giọng nói demo',
  'set.demoSub': 'Giả lập bot giọng nói ngay trên trình duyệt',
  'set.offline': 'Không kết nối được API nên bạn đang dùng bản demo ngoại tuyến. Dữ liệu sẽ không được lưu.',
  'set.retake': 'Làm lại bài kiểm tra trình độ',
  'pace.Slow': 'Chậm',
  'pace.Normal': 'Bình thường',
  'pace.Fast': 'Nhanh',
  'level.A1': 'Mới bắt đầu',
  'level.A2': 'Sơ cấp',
  'level.B1': 'Trung cấp',
  'level.B2': 'Trung cao cấp',
  'level.C1': 'Nâng cao',
  'level.C2': 'Thành thạo',
}

const DICT: Record<Lang, Record<Key, string>> = { en, vi }

/** Vietnamese titles, descriptions and goals for the built-in scenarios. The English practice lines (opener,
 * target words) deliberately stay English. Imported scenarios without an entry fall back to their English text. */
const SCENARIO_VI: Record<string, Pick<Scenario, 'title' | 'description' | 'goal'>> = {
  cafe: { title: 'Gọi đồ ở quán cà phê', description: 'Cách nhờ lịch sự và trò chuyện ngắn với nhân viên pha chế.', goal: 'Gọi một đồ uống và một món ăn nhẹ, rồi xin thêm một lượt nước.' },
  intro: { title: 'Giới thiệu bản thân', description: 'Tên, nghề nghiệp, quê quán và sở thích.', goal: 'Giới thiệu bản thân trong bốn câu.' },
  directions: { title: 'Hỏi đường', description: 'Tìm một ga tàu, ngân hàng hoặc hiệu thuốc.', goal: 'Hỏi đường rồi nhắc lại chỉ dẫn để kiểm tra.' },
  interview: { title: 'Phỏng vấn xin việc', description: 'Nói về kinh nghiệm, điểm mạnh và mục tiêu.', goal: 'Trả lời ba câu hỏi phỏng vấn thường gặp.' },
  hotel: { title: 'Đặt phòng khách sạn', description: 'Ngày ở, giá phòng và các yêu cầu đặc biệt.', goal: 'Đặt một phòng cho hai đêm.' },
  remote: { title: 'Tranh luận về làm việc từ xa', description: 'Bảo vệ một quan điểm và đáp lại phản biện.', goal: 'Bảo vệ một phía trong năm phút.' },
}

type Vars = Record<string, string | number>

type I18n = {
  lang: Lang
  setLang: (l: Lang) => void
  /** Browser locale for dates and numbers. */
  locale: string
  t: (key: Key, vars?: Vars) => string
  scenario: (s: Scenario) => Scenario
  levelName: (l: Level) => string
}

const Ctx = createContext<I18n | null>(null)

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(detect)

  useEffect(() => {
    document.documentElement.lang = lang // also switches the font stack in CSS
  }, [lang])

  const setLang = useCallback((l: Lang) => {
    setLangState(l)
    try {
      localStorage.setItem(STORAGE_KEY, l)
    } catch {
      /* storage unavailable: the choice lasts for this visit */
    }
  }, [])

  const value = useMemo<I18n>(() => {
    const t = (key: Key, vars?: Vars) => (DICT[lang][key] ?? en[key] ?? key).replace(/\{(\w+)\}/g, (_, k: string) => String(vars?.[k] ?? `{${k}}`))
    return {
      lang,
      setLang,
      locale: lang === 'vi' ? 'vi-VN' : 'en-GB',
      t,
      scenario: (s) => (lang === 'vi' && SCENARIO_VI[s.id] ? { ...s, ...SCENARIO_VI[s.id] } : s),
      levelName: (l) => t(`level.${l}` as Key),
    }
  }, [lang, setLang])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useI18n(): I18n {
  const v = useContext(Ctx)
  if (!v) throw new Error('useI18n must be used inside <I18nProvider>')
  return v
}

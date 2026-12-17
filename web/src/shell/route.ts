// The address of each page, so that a reload stays on the page and the browser's back button goes to the page before. Pure, so it is
// tested on its own (route.test.ts). The pages themselves are chosen in App.tsx; this only maps them to paths and back.

export type Page = 'landing' | 'onboard' | 'home' | 'path' | 'scen' | 'chat' | 'summary' | 'vocab' | 'pron' | 'shadow' | 'news' | 'progress' | 'vtest' | 'arena' | 'board' | 'friends' | 'settings' | 'billing' | 'admin'

const PATH: Record<Page, string> = {
  landing: '/', // the page about Parlavo, for everybody (a signed-in learner gets a button into the app)
  onboard: '/home',
  home: '/home',
  path: '/path',
  scen: '/scenarios',
  chat: '/scenarios/talk',
  summary: '/scenarios/summary',
  vocab: '/vocabulary',
  vtest: '/vocabulary/test',
  pron: '/pronunciation',
  shadow: '/shadowing',
  news: '/news',
  progress: '/progress',
  arena: '/arena',
  board: '/leaderboard',
  friends: '/friends',
  settings: '/settings',
  billing: '/billing', // credits and the monthly plan; PayOS sends the learner back here (?order=<code>)
  admin: '/admin',
}

export type Where = { page: Page; article: number | null; sub: string | null }

/** The parts of a page that have an address of their own (the segment after the page's path): the Vocabulary views and a word set, the
 *  tabs of Pronunciation, Shadowing and Admin. A segment that is not here is not an address, and the page opens on its first part. */
const SUB: Partial<Record<Page, (s: string) => boolean>> = {
  vocab: (s) => ['learn', 'review', 'words', 'sets', 'quiz', 'plan', 'settings'].includes(s) || /^sets\/[A-Za-z0-9_-]{1,60}$/.test(s),
  pron: (s) => ['sounds', 'basic', 'text'].includes(s),
  shadow: (s) => ['levels', 'text'].includes(s),
  admin: (s) => ['overview', 'users', 'orders', 'scenarios', 'words', 'questions', 'teachers', 'news', 'log', 'keys', 'voices'].includes(s), // the feedback tab is the page itself
  arena: (s) => /^duel\/\d{1,9}$/.test(s), // a duel being played or its result
  friends: (s) => /^add\/[A-Za-z0-9]{4,12}$/.test(s), // a friend's invite link: the add box is filled in with their code
}

/** The path of a page; a news article has its own (/news/42), and so do the parts listed in SUB (/vocabulary/words, /vocabulary/sets/toeic-1). */
export function pathFor(page: Page, article: number | null = null, sub: string | null = null): string {
  if (page === 'news' && article !== null) return `${PATH.news}/${article}`
  return sub && SUB[page]?.(sub) ? `${PATH[page]}/${sub}` : PATH[page]
}

/** The page a path stands for. A conversation and its summary cannot be opened again from an address (they need what happened in the
 *  page), so they go to the scenario list; anything unknown goes home. */
export function parsePath(pathname: string): Where {
  const clean = pathname.replace(/\/+$/, '') || '/'
  if (clean === '/env') return { page: 'admin', article: null, sub: 'keys' } // the short address of the API keys tab (admins only, like /admin)
  const article = /^\/news\/(\d{1,9})$/.exec(clean)
  if (article) return { page: 'news', article: Number(article[1]), sub: null }
  if (clean === '/scenarios/talk' || clean === '/scenarios/summary') return { page: 'scen', article: null, sub: null }
  const pages = (Object.keys(PATH) as Page[]).filter((p) => p !== 'onboard' && p !== 'chat' && p !== 'summary')
  const hit = pages.find((p) => PATH[p] === clean)
  if (hit) return { page: hit, article: null, sub: null }
  for (const p of pages) {
    const sub = SUB[p] && clean.startsWith(`${PATH[p]}/`) ? clean.slice(PATH[p].length + 1) : ''
    if (sub && SUB[p]!(sub)) return { page: p, article: null, sub }
  }
  return { page: 'home', article: null, sub: null } // anything unknown goes to the learner's home page
}

/** The sign-in pop-up on the landing page has its own addresses: /login and /signup (a visitor's link, and the back button closes it). */
export const authDialogOf = (pathname: string): 'login' | 'signup' | null => {
  const clean = pathname.replace(/\/+$/, '')
  return clean === '/login' ? 'login' : clean === '/signup' ? 'signup' : null
}

/** A link from an email: /verify?token=... confirms an address, /reset?token=... chooses a new password. Not a page of the app (it works signed in or not). */
export type EmailLink = { kind: 'verify' | 'reset'; token: string }
export function emailLinkOf(pathname: string, search: string): EmailLink | null {
  const kind = pathname.replace(/\/+$/, '') === '/verify' ? 'verify' : pathname.replace(/\/+$/, '') === '/reset' ? 'reset' : null
  const token = new URLSearchParams(search).get('token') ?? ''
  return kind && /^[\w-]{10,200}$/.test(token) ? { kind, token } : null
}

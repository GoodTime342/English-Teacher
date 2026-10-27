// The address of each page, so that a reload stays on the page and the browser's back button goes to the page before. Pure, so it is
// tested on its own (route.test.ts). The pages themselves are chosen in App.tsx; this only maps them to paths and back.

export type Page = 'onboard' | 'home' | 'path' | 'scen' | 'chat' | 'summary' | 'vocab' | 'pron' | 'shadow' | 'news' | 'progress' | 'vtest' | 'settings' | 'admin'

const PATH: Record<Page, string> = {
  onboard: '/',
  home: '/',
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
  settings: '/settings',
  admin: '/admin',
}

export type Where = { page: Page; article: number | null }

/** The path of a page; a news article has its own (/news/42). */
export function pathFor(page: Page, article: number | null = null): string {
  return page === 'news' && article !== null ? `${PATH.news}/${article}` : PATH[page]
}

/** The page a path stands for. A conversation and its summary cannot be opened again from an address (they need what happened in the
 *  page), so they go to the scenario list; anything unknown goes home. */
export function parsePath(pathname: string): Where {
  const clean = pathname.replace(/\/+$/, '') || '/'
  const article = /^\/news\/(\d{1,9})$/.exec(clean)
  if (article) return { page: 'news', article: Number(article[1]) }
  if (clean === '/scenarios/talk' || clean === '/scenarios/summary') return { page: 'scen', article: null }
  const hit = (Object.keys(PATH) as Page[]).find((p) => p !== 'onboard' && p !== 'chat' && p !== 'summary' && PATH[p] === clean)
  return { page: hit ?? 'home', article: null }
}

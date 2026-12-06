// The side menu: six learning entries in the order of a study day (Home, Speak, Vocabulary, News, Progress, Arena), then Settings and Admin at the foot; some hold several pages, shown as tabs at the top of the page. Pure, so it is tested on its own.

export const SCREENS = ['home', 'path', 'scen', 'chat', 'summary', 'vocab', 'pron', 'shadow', 'news', 'progress', 'vtest', 'arena', 'board', 'friends', 'settings', 'billing', 'admin'] as const
export type PageId = (typeof SCREENS)[number]

export type NavGroup = {
  id: string
  icon: string
  /** i18n key of the menu entry */
  label: string
  /** every page that belongs to the entry (it is highlighted on all of them) */
  pages: PageId[]
  /** the pages shown as tabs (only when there are two or more), with their i18n keys */
  tabs: { page: PageId; label: string }[]
}

export const GROUPS: NavGroup[] = [
  { id: 'home', icon: 'ph-house', label: 'nav.home', pages: ['home', 'path'], tabs: [{ page: 'home', label: 'path.today' }, { page: 'path', label: 'nav.path' }] },
  { id: 'speak', icon: 'ph-microphone', label: 'nav.speak', pages: ['scen', 'chat', 'summary', 'pron', 'shadow'], tabs: [{ page: 'scen', label: 'nav.scenarios' }, { page: 'pron', label: 'nav.pron' }, { page: 'shadow', label: 'nav.shadow' }] },
  { id: 'vocab', icon: 'ph-cards', label: 'nav.vocabulary', pages: ['vocab', 'vtest'], tabs: [{ page: 'vocab', label: 'nav.overview' }, { page: 'vtest', label: 'nav.vtest' }] },
  { id: 'news', icon: 'ph-newspaper', label: 'nav.news', pages: ['news'], tabs: [] },
  { id: 'progress', icon: 'ph-chart-bar', label: 'nav.progress', pages: ['progress'], tabs: [] },
  { id: 'arena', icon: 'ph-trophy', label: 'nav.arena', pages: ['arena', 'board', 'friends'], tabs: [{ page: 'arena', label: 'nav.duels' }, { page: 'board', label: 'nav.board' }, { page: 'friends', label: 'nav.friends' }] },
  { id: 'settings', icon: 'ph-gear-six', label: 'nav.settings', pages: ['settings', 'billing'], tabs: [] }, // at the foot of the menu
  { id: 'admin', icon: 'ph-shield-check', label: 'nav.admin', pages: ['admin'], tabs: [] }, // shown to admins only
]

/** The entries at the foot of the menu, under the Premium card. */
export const FOOT = ['settings', 'admin']

export const groupOf = (page: string): NavGroup | undefined => GROUPS.find((g) => (g.pages as string[]).includes(page))

/** The tabs to show on `page`: only for a page of an entry that has several, and not in the middle of a conversation or on its summary. */
export const tabsFor = (page: string) => {
  const g = groupOf(page)
  return g && g.tabs.length > 1 && g.tabs.some((t) => t.page === page) ? g.tabs : []
}

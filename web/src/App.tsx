import { Fragment, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { signOut, type SignIn } from './auth/auth'
import GuestLogoutDialog from './auth/GuestLogoutDialog'
import { detectBackend, type Backend } from './backend'
import TopBar from './shell/TopBar'
import BuddyNudge from './shell/BuddyNudge'
import { isMascot } from './profile/mascots'
import { enableHostedVoice } from './audio/speech'
import Brand from './ui/Brand'
import { FOOT, GROUPS, groupOf, tabsFor, type NavGroup } from './shell/navGroups'
import SideMe from './shell/SideMe'
import Segmented from './ui/Segmented'
import Chat from './chat/Chat'
import { config } from './config'
import { Loading, Pending } from './ui/Pending'
import { Admin, ArenaPage, Billing, Board, Friends, LearningPath, News, Pronunciation, Shadowing, VocabSizeTest, prefetchScreens } from './shell/lazyScreens'
import { setBuddyName } from './buddyState.ts'
import { toApiLang, useI18n, type Key } from './i18n'
import FreeLimitNotice from './billing/FreeLimitNotice'
import Landing from './onboarding/Landing'
import Onboarding from './onboarding/Onboarding'
import { markAskGoal, takeAskGoal } from './auth/askGoal'
import { warmData } from './ui/readCache'
import GuideTour from './onboarding/GuideTour'
import LevelUp from './progress/LevelUp'
import QuickActions from './shell/QuickActions'
import { Home, Progress, Scenarios, Settings, Summary, Vocab } from './shell/Screens'
import { clearSession, getSession, saveSession, type MockSession } from './auth/session'
import { resizeSquare, type Crop } from './pictures/image'
import Modal from './ui/Modal'
import ProfileCard from './profile/ProfileCard'
import { setPace } from './audio/speech'
import type { Scenario, SessionResult, Settings as UserSettings, User } from './types'
import EmailLinkPage from './auth/EmailLinkPage'
import VerifyBanner from './auth/VerifyBanner'
import { emailLinkOf, parsePath, pathFor, type Page } from './shell/route'
import './App.css'
import './pages.css'

type Screen = Page

const desktopRail = () => window.matchMedia('(min-width: 961px)')
const hasDesktopRail = () => desktopRail().matches
const subscribeDesktopRail = (change: () => void) => {
  const query = desktopRail()
  query.addEventListener('change', change)
  return () => query.removeEventListener('change', change)
}

export default function App() {
  const { t, lang } = useI18n()
  const showRail = useSyncExternalStore(subscribeDesktopRail, hasDesktopRail)
  const [session, setSession] = useState<MockSession | null>(getSession)
  const [backend, setBackend] = useState<Backend | null>(null)
  const [user, setUser] = useState<User | null>(null)
  setBuddyName(t(`mascot.${user && isMascot(user.settings.mascot) ? user.settings.mascot : 'pip'}.n` as Key).split(' ')[0]) // texts that name the teacher speak of the learner's buddy
  const [bootFail, setBootFail] = useState<{ boot: number; session: unknown; msg: string } | null>(null)
  const [notice, setNotice] = useState<Key | null>(null) // shown on the sign-in screen (the session ended)
  const [boot, setBoot] = useState(0)
  const [link, setLink] = useState(() => emailLinkOf(window.location.pathname, window.location.search)) // opened from a link in an email (see EmailLinkPage.tsx)
  const [screen, setScreenState] = useState<Screen>('onboard')
  const [sub, setSub] = useState<string | null>(null) // the part of the page that is in the address too (/vocabulary/words); a new page starts without one
  const [reviewNotice, setReviewNotice] = useState<Key | null>(null)
  const setScreen = useCallback((s: Screen | ((cur: Screen) => Screen)) => (setReviewNotice(null), setSub(null), setScreenState(s)), [])
  const [newsId, setNewsId] = useState<number | null>(null) // the news article being read: part of the address (/news/42)
  const justSignedIn = useRef(false) // the learner has just signed in on the landing page: the app opens on the home page, not on the landing page again
  const firstUrl = useRef(true) // the first address written after loading replaces the entry the browser opened with
  const popped = useRef(false) // the page was changed by the back or forward button, so the address is already right
  const lastIn = useRef<Record<string, Screen>>({}) // the page each menu entry was last left on (an entry can hold several)
  useEffect(() => {
    const g = groupOf(screen)
    if (g && screen !== 'chat' && screen !== 'summary') lastIn.current[g.id] = screen
  }, [screen])
  const [scenario, setScenario] = useState<Scenario | null>(null)
  const [result, setResult] = useState<SessionResult | null>(null)
  // Demo mode fakes the voice bot; it starts on until VITE_BOT_URL is configured.
  const [demo, setDemo] = useState(!config.botUrl)
  const [profileOpen, setProfileOpen] = useState(false)
  const [guestLogout, setGuestLogout] = useState(false) // a guest asked to log out: warn that the progress will be lost first
  const [goalOnly, setGoalOnly] = useState(false) // a guest has just made an account: only the goal is asked (a guest is asked nothing)
  const [tour, setTour] = useState(false) // the guided tour: right after onboarding, and from Settings
  const [addReq, setAddReq] = useState<{ word: string; n: number } | null>(null) // a word to put in the add form on the Vocabulary page
  const nav = useRef<HTMLElement>(null)
  const [assistantHost, setAssistantHost] = useState<HTMLDivElement | null>(null)

  useEffect(() => {
    const list = nav.current
    const active = list?.querySelector<HTMLButtonElement>('[aria-current="page"]')
    if (!list || !active || list.scrollWidth <= list.clientWidth) return
    const bounds = list.getBoundingClientRect()
    const item = active.getBoundingClientRect()
    if (item.left < bounds.left || item.right > bounds.right) {
      list.scrollLeft += item.left - bounds.left - (bounds.width - item.width) / 2
    }
  }, [screen, user?.settings.arena_on, user?.admin, lang])

  const signedInReady = !!user
  useEffect(() => { if (signedInReady) prefetchScreens(!!user?.admin) }, [signedInReady]) // eslint-disable-line react-hooks/exhaustive-deps
  const ready = !!backend && !!user?.onboarded
  useEffect(() => { if (backend && ready) warmData(backend) }, [backend, ready]) // the data of the other pages, fetched in the background (readCache.ts)

  // why loading the learner failed, for this attempt only: a retry or another sign-in shows "loading" again
  const bootError = bootFail && bootFail.boot === boot && bootFail.session === session ? bootFail.msg : ''
  // Load the learner once someone is signed in (no server call happens on the login screen).
  useEffect(() => {
    if (!session) return
    detectBackend()
      .then(async (b) => {
        let u = await b.me()
        if (session.account && !u.account) {
          // signed in with Google here, but the server no longer has the session (it ran out, or was ended elsewhere)
          clearSession()
          setSession(null)
          setNotice('login.expired')
          return
        }
        // A guest is asked nothing: they go straight in at the lowest level (the same as skipping everything). The goal is asked after they make an account.
        if (!u.onboarded && !u.account) u = await b.submitPlacement([]).then((r) => r.user, () => u)
        const ask = !!u.account && u.onboarded && takeAskGoal()
        setGoalOnly(ask)
        setBackend(b)
        enableHostedVoice(b) // the server's voices for words, when it has them
        setUser(u)
        const where = parsePath(window.location.pathname) // a reload (or a link) opens the page in the address
        const page = where.page === 'landing' && justSignedIn.current ? 'home' : where.page
        justSignedIn.current = false
        const blocked = (p: string) => (p === 'admin' && !u.admin) || (['arena', 'board', 'friends'].includes(p) && !u.settings.arena_on) // pages the learner may not see
        setScreen(!u.onboarded || ask ? 'onboard' : blocked(page) ? 'home' : page)
        setNewsId(u.onboarded ? where.article : null)
        setSub(u.onboarded && !blocked(where.page) ? where.sub : null)
      })
      .catch((e) => setBootFail({ boot, session, msg: String(e.message ?? e) }))
  }, [boot, session, setScreen])

  useLayoutEffect(() => {
    if (!popped.current) window.scrollTo({ top: 0, behavior: 'instant' })
  }, [screen, newsId])

  // The address follows the page (each page is a step in the browser's history), and the back and forward buttons change the page.
  useEffect(() => {
    if (!user) return
    const want = pathFor(screen, newsId, sub)
    if (window.location.pathname !== want) {
      if (firstUrl.current || popped.current) window.history.replaceState(null, '', want)
      else window.history.pushState(null, '', want)
    }
    firstUrl.current = false
    popped.current = false
  }, [screen, newsId, sub, user])
  useEffect(() => {
    const back = () => {
      const where = parsePath(window.location.pathname)
      popped.current = true
      setScreen((cur) => (cur === 'onboard' ? cur : where.page))
      setNewsId(where.article)
      setSub(where.sub)
    }
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [setScreen])

  // Keep the API's copy of the interface language equal to this device's, so session feedback is written in it.
  useEffect(() => {
    if (backend && user && user.settings.ui_lang !== toApiLang(lang)) {
      backend.updateMe({ settings: { ui_lang: toApiLang(lang) } }).then(setUser, () => undefined)
    }
  }, [lang, backend, user])

  // Everything read aloud follows the saved speaking pace.
  const savedPace = user?.settings.pace
  useEffect(() => {
    if (savedPace) setPace(savedPace)
  }, [savedPace])

  const login = (s: MockSession) => (saveSession(s), (justSignedIn.current = true), setSession(s))
  // A guest who logs out loses the progress, so they are warned first (and can save it by making an account); an account just logs out.
  const requestLogout = () => (user && !user.account && !backend?.offline ? setGuestLogout(true) : void logout())
  const onSignedIn = (r: SignIn) => (saveSession({ email: r.user.account?.email ?? '', name: r.user.name, guest: false, account: true }), markAskGoal(r.user.goal), window.location.reload())
  const logout = async () => {
    // Clear any server cookie even when the local session says guest; a stale account cookie must not win over the next login.
    await signOut().catch(() => undefined)
    clearSession()
    setSession(null)
    setUser(null)
    setBackend(null)
    setScenario(null)
    setResult(null)
    firstUrl.current = true
    window.history.replaceState(null, '', '/') // signed out: back to the landing page
  }

  if (link) {
    // after the link: sign in (a new password), or on to the app / the landing page
    const done = (toLogin: boolean) => {
      window.history.replaceState(null, '', toLogin && !session ? '/login' : session ? '/home' : '/')
      setLink(null)
    }
    return <EmailLinkPage link={link} onDone={done} />
  }

  if (!session) return <Landing onLogin={(s) => (setNotice(null), login(s))} notice={notice} />

  if (bootError.includes('account_disabled')) {
    // an administrator suspended the account: nothing else can be shown
    return (
      <div className="theme-root"><div className="shell" style={{ flexDirection: 'column', alignItems: 'center', padding: '24px 16px' }}>
        <div className="card elev-md login-card" data-account-suspended>
          <Brand large style={{ padding: 0 }} />
          <h2 style={{ margin: 0 }}>{t('acct.suspendedTitle')}</h2>
          <p style={{ margin: 0 }}>{t('acct.suspendedText')}</p>
          <button type="button" className="btn btn-secondary" onClick={logout}>{t('common.logout')}</button>
        </div>
      </div></div>
    )
  }

  if (!backend || !user) {
    return (
      <div className="theme-root"><div className="shell"><main><Pending error={bootError} reload={() => setBoot(boot + 1)} /></main></div></div>
    )
  }

  // the root address is the landing page for everybody; a learner who is signed in gets a button into the app
  if (screen === 'landing') return <Landing signedIn onOpen={() => setScreen('home')} />

  const start = (s: Scenario) => (setScenario(s), setScreen('chat'))
  const tabs = tabsFor(screen)
  // Optimistic: show the change at once, and roll back if the API refuses it.
  const patchSettings = (patch: Partial<UserSettings>) => {
    const before = user
    setUser({ ...user, settings: { ...user.settings, ...patch } })
    backend.updateMe({ settings: patch }).then(setUser, () => setUser(before))
  }
  const setFixOn = (v: boolean) => patchSettings({ fix_on: v })
  const saveProfile = async (patch: { name: string; goal: string }) => setUser(await backend.updateMe(patch))
  // a new photo: cut to the square the learner placed (the middle one if none) and shrunk here, uploaded straight to storage, then made the profile picture; null removes it
  const changeAvatar = async (file: File | null, crop?: Crop) => setUser(await backend.setAvatar(file ? await backend.uploadAvatar(await resizeSquare(file, crop)) : null))

  // focus mode: learning new words, a review session and a duel fill the page, without the menu, the top buttons or Ask
  const focus = (screen === 'vocab' && (sub === 'learn' || sub === 'review')) || (screen === 'arena' && /^duel\/\d+$/.test(sub ?? ''))
  const navButton = (g: NavGroup) => {
    const inGroup = groupOf(screen)?.id === g.id
    const on = inGroup && !(screen === 'billing' && g.id === 'settings' && !user.premium) // Premium has its own card in the menu
    const openPage = () => {
      const target = g.id === 'settings' ? 'settings' : (inGroup ? screen : (lastIn.current[g.id] ?? g.pages[0]))
      setAddReq(null)
      setNewsId(null)
      setScreen(target)
    }
    return (
      <button key={g.id} type="button" className={on ? 'active' : ''} aria-current={on ? 'page' : undefined} aria-label={t(g.label as Key)} data-nav={g.id} onClick={openPage}>
        <i className={`ph${on ? '-fill' : ''} ${g.icon}`} aria-hidden="true" /><span className="nav-label">{t(g.label as Key)}</span>
        {g.id === 'vocab' && <span className="nav-short" aria-hidden>{t('side.words')}</span>}
      </button>
    )
  }
  const account = (
    <div className="site-account">
      <SideMe backend={backend} user={user} inRail={showRail} onOpen={() => setProfileOpen(true)} onLogout={requestLogout} />
    </div>
  )

  return (
    <div className="theme-root">
    <div className={`shell${screen !== 'onboard' && !focus ? ' has-navigation' : ''}${screen === 'chat' ? ' in-chat' : ''}${focus ? ' focus' : ''}`}>
      {screen !== 'onboard' && !focus && (
        <header className="site-header">
          <a className="skip-link" href="#main-content">{t('common.skipToContent')}</a>
          <div className="site-masthead">
            <Brand onClick={() => (screen === 'home' ? window.location.reload() : (setAddReq(null), setNewsId(null), setScreen('home')))} />
            {!showRail && account}
            {screen !== 'chat' && (
              <div className="workspace-tools">
                <QuickActions backend={backend} user={user} demo={demo} assistantHost={assistantHost} onAddOwn={(word) => (setAddReq((r) => ({ word, n: (r?.n ?? 0) + 1 })), setScreen('vocab'))} />
                <TopBar backend={backend} premium={!!user.premium} arenaOn={!!user.settings.arena_on} hasMascot={isMascot(user.settings.mascot)} goto={setScreen} />
              </div>
            )}
          </div>
          <nav ref={nav} className="site-nav" aria-label={t('side.main')}>
            <div className="site-nav-pages">
              {GROUPS.filter((g) => !FOOT.includes(g.id) && (g.id !== 'arena' || user.settings.arena_on)).map(navButton)}
            </div>
            <div className="site-nav-footer">
              {!user.premium && (
                <button type="button" className="side-premium" data-side-premium aria-current={screen === 'billing' ? 'page' : undefined} onClick={() => setScreen('billing')}>
                  <span className="side-premium-t">
                    <i className="ph ph-crown" aria-hidden />
                    <span>{t('side.premium')}</span>
                    <i className="ph ph-caret-right" aria-hidden />
                  </span>
                  <span className="side-premium-s">{t('side.premiumSub')}</span>
                </button>
              )}
              {GROUPS.filter((g) => FOOT.includes(g.id) && (g.id !== 'admin' || user.admin)).map((g) => (
                <Fragment key={g.id}>
                  {navButton(g)}
                  {showRail && g.id === 'settings' && account}
                </Fragment>
              ))}
            </div>
          </nav>
        </header>
      )}
      <main id="main-content" tabIndex={-1}>
        {tabs.length > 0 && !focus && (
          <div className="workspace-bar" data-page-tabs>
            <Segmented label={t('nav.sections')} value={screen} onChange={(v) => setScreen(v as Screen)} options={tabs.map((x) => ({ value: x.page, label: t(x.label as Key) }))} />
          </div>
        )}
        <VerifyBanner user={user} onUser={setUser} />
        <FreeLimitNotice onUpgrade={() => setScreen('billing')} />
        <Suspense fallback={<Loading />}>
          {screen === 'onboard' && <Onboarding backend={backend} user={user} defaultName={session.name} goalOnly={goalOnly} onDone={(u) => (setUser(u), setGoalOnly(false), setScreen('home'), setTour(!goalOnly))} />}
          {screen === 'home' && <Home backend={backend} onStart={start} goScen={() => setScreen('scen')} goPath={() => setScreen('path')} go={setScreen} goPage={setScreen} onAddOwn={(word) => (setAddReq((r) => ({ word, n: (r?.n ?? 0) + 1 })), setScreen('vocab'))} />}
          {screen === 'path' && <LearningPath backend={backend} user={user} onStart={start} go={setScreen} />}
          {screen === 'scen' && <Scenarios backend={backend} onStart={start} />}
          {screen === 'chat' && scenario && (
            <Chat
              key={scenario.id}
              backend={backend}
              scenario={scenario}
              level={user.level}
              pace={user.settings.pace}
              demo={demo}
              fixOn={user.settings.fix_on}
              setFixOn={setFixOn}
              onEnd={(r) => (setResult(r), setUser(r.user), setScreen('summary'))}
              ageBand={user.age_band}
              lastTeacher={user.persona_id}
              onAgeBand={(band) => (setUser({ ...user, age_band: band }), backend.updateMe({ age_band: band }).then(setUser, () => undefined))}
            />
          )}
          {screen === 'summary' && result && <Summary backend={backend} result={result} goScen={() => setScreen('scen')} goHome={() => setScreen('home')} goVocab={() => {
            setScreen('vocab')
            setReviewNotice(backend.offline ? 'sum.demoNotSaved' : 'sum.added')
          }} />}
          {screen === 'vocab' && !focus && reviewNotice && (
            <div className={`feedback review-added${backend.offline ? '' : ' ok'}`} role="status">
              <i className={backend.offline ? 'ph ph-info' : 'ph ph-check-circle'} aria-hidden />{t(reviewNotice)}
            </div>
          )}
          {screen === 'vocab' && <Vocab backend={backend} addWord={addReq} settings={user.settings} onSetting={patchSettings} sub={sub} onSub={setSub} />}
          {screen === 'pron' && <Pronunciation backend={backend} sub={sub} onSub={setSub} />}
          {screen === 'shadow' && <Shadowing backend={backend} sub={sub} onSub={setSub} />}
          {screen === 'news' && <News backend={backend} user={user} open={newsId} setOpen={setNewsId} onSetting={patchSettings} onAddOwn={(word) => (setAddReq((r) => ({ word, n: (r?.n ?? 0) + 1 })), setScreen('vocab'))} />}
          {screen === 'progress' && <Progress backend={backend} />}
          {screen === 'vtest' && <VocabSizeTest backend={backend} go={setScreen} />}
          {screen === 'arena' && user.settings.arena_on && <ArenaPage backend={backend} sub={sub} onSub={setSub} go={setScreen} />}
          {screen === 'board' && user.settings.arena_on && <Board backend={backend} go={setScreen} />}
          {screen === 'friends' && user.settings.arena_on && <Friends backend={backend} sub={sub} onSub={setSub} openDuel={(id) => (setScreen('arena'), setSub(`duel/${id}`))} />}
          {screen === 'billing' && <Billing backend={backend} />}
          {screen === 'admin' && user.admin && <Admin backend={backend} sub={sub} onSub={setSub} />}
          {screen === 'settings' && <Settings backend={backend} user={user} session={session} demo={demo} setDemo={setDemo} offline={backend.offline} onSetting={patchSettings} onOpenProfile={() => setProfileOpen(true)} onSignedIn={onSignedIn} replay={() => setScreen('onboard')} replayTour={() => setTour(true)} onLogout={requestLogout} goBilling={() => setScreen('billing')} />}
        </Suspense>
      </main>
      <div className="buddy-slot" ref={setAssistantHost} />
      {screen !== 'onboard' && <LevelUp backend={backend} screen={screen} />}
      {tour && screen !== 'onboard' && <GuideTour go={setScreen} onClose={() => setTour(false)} />}
      {guestLogout && <GuestLogoutDialog onClose={() => setGuestLogout(false)} onLogout={() => (setGuestLogout(false), void logout())} onSignedIn={onSignedIn} />}
      {profileOpen && <Modal title={t('prof.title')} onClose={() => setProfileOpen(false)} width={720}>
        {!user.account && !backend.offline && (
          <div data-profile-guest className="card" style={{ padding: 14, gap: 8, marginBottom: 14, background: 'color-mix(in srgb, var(--color-accent) 12%, transparent)' }}>
            <div style={{ fontSize: 14, fontWeight: 500 }}><i className="ph ph-shield-check" style={{ color: 'var(--color-accent)', marginRight: 8 }} />{t('prof.guestTitle')}</div>
            <div className="card-meta">{t('prof.guestSub')}</div>
            <button type="button" className="btn btn-primary" data-profile-signup onClick={() => (setProfileOpen(false), setScreen('settings'), window.setTimeout(() => document.querySelector('[data-settings-signup]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 150))} style={{ alignSelf: 'flex-start' }}>{t('prof.guestCta')}</button>
          </div>
        )}
        <ProfileCard backend={backend} onPremium={() => (setProfileOpen(false), setScreen('billing'))} user={user} onSave={saveProfile} onAvatar={changeAvatar} onSetting={patchSettings} />
      </Modal>}
      {screen !== 'onboard' && screen !== 'chat' && !focus && isMascot(user.settings.mascot) && (
        <BuddyNudge backend={backend} buddy={user.settings.mascot} settings={user.settings} goto={setScreen} onGuide={() => setTour(true)} />
      )}
    </div>
    </div>
  )
}

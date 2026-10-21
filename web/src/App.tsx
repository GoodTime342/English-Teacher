import { useEffect, useState } from 'react'
import { detectBackend, type Backend } from './backend'
import Chat from './Chat'
import { config } from './config'
import { Pending } from './hooks'
import Onboarding from './Onboarding'
import { Home, Progress, Scenarios, Settings, Summary, Vocab } from './Screens'
import type { Scenario, SessionResult, User } from './types'
import './App.css'

type Screen = 'onboard' | 'home' | 'scen' | 'chat' | 'summary' | 'vocab' | 'progress' | 'settings'

const NAV: [Screen, string, string][] = [
  ['home', 'ph-house', 'Home'],
  ['scen', 'ph-chats-circle', 'Scenarios'],
  ['vocab', 'ph-cards', 'Vocabulary'],
  ['progress', 'ph-chart-line-up', 'Progress'],
  ['settings', 'ph-gear', 'Settings'],
]

export default function App() {
  const [backend, setBackend] = useState<Backend | null>(null)
  const [user, setUser] = useState<User | null>(null)
  const [bootError, setBootError] = useState('')
  const [boot, setBoot] = useState(0)
  const [screen, setScreen] = useState<Screen>('onboard')
  const [scenario, setScenario] = useState<Scenario | null>(null)
  const [result, setResult] = useState<SessionResult | null>(null)
  // Demo mode fakes the voice bot; it starts on until VITE_BOT_URL is configured.
  const [demo, setDemo] = useState(!config.botUrl)

  useEffect(() => {
    setBootError('')
    detectBackend()
      .then(async (b) => {
        const u = await b.me()
        setBackend(b)
        setUser(u)
        setScreen(u.onboarded ? 'home' : 'onboard')
      })
      .catch((e) => setBootError(String(e.message ?? e)))
  }, [boot])

  if (!backend || !user) {
    return (
      <div className="theme-root"><div className="shell"><main><Pending error={bootError} reload={() => setBoot(boot + 1)} /></main></div></div>
    )
  }

  const start = (s: Scenario) => (setScenario(s), setScreen('chat'))
  const active = (k: Screen) => screen === k || (k === 'scen' && (screen === 'chat' || screen === 'summary'))
  const setFixOn = (v: boolean) => {
    setUser({ ...user, settings: { ...user.settings, fix_on: v } })
    backend.updateMe({ settings: { fix_on: v } }).then(setUser, () => undefined)
  }

  return (
    <div className="theme-root">
    <div className="shell">
      {screen !== 'onboard' && (
        <aside>
          <div className="brand"><i className="ph ph-waveform" />Talkwise</div>
          <nav>
            {NAV.map(([k, icon, label]) => (
              <button key={k} className={active(k) ? 'active' : ''} onClick={() => setScreen(k)}>
                <i className={`ph ${icon}`} />{label}
              </button>
            ))}
          </nav>
          <div className="me">
            <div className="avatar" style={{ width: 32, height: 32, fontSize: 13 }}>{(user.name || '?').slice(0, 2).toUpperCase()}</div>
            <div>
              <div style={{ fontSize: 13, fontWeight: 500 }}>{user.name || 'Learner'}</div>
              <div style={{ fontSize: 11, color: 'var(--color-neutral-400)' }}>Level {user.level}{backend.offline ? ' · offline demo' : ''}</div>
            </div>
          </div>
        </aside>
      )}
      <main>
        {screen === 'onboard' && <Onboarding backend={backend} user={user} onDone={(u) => (setUser(u), setScreen('home'))} />}
        {screen === 'home' && <Home backend={backend} onStart={start} goScen={() => setScreen('scen')} />}
        {screen === 'scen' && <Scenarios backend={backend} onStart={start} />}
        {screen === 'chat' && scenario && (
          <Chat
            key={scenario.id}
            backend={backend}
            scenario={scenario}
            level={user.level}
            demo={demo}
            fixOn={user.settings.fix_on}
            setFixOn={setFixOn}
            onEnd={(r) => (setResult(r), setUser(r.user), setScreen('summary'))}
          />
        )}
        {screen === 'summary' && result && <Summary backend={backend} result={result} goScen={() => setScreen('scen')} goHome={() => setScreen('home')} goVocab={() => setScreen('vocab')} />}
        {screen === 'vocab' && <Vocab backend={backend} />}
        {screen === 'progress' && <Progress backend={backend} />}
        {screen === 'settings' && <Settings user={user} demo={demo} setDemo={setDemo} offline={backend.offline} setFixOn={setFixOn} replay={() => setScreen('onboard')} />}
      </main>
    </div>
    </div>
  )
}

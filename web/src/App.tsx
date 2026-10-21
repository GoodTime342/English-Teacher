import { useState } from 'react'
import Chat, { type Result } from './Chat'
import { config } from './config'
import type { Level, Scenario } from './data'
import Onboarding from './Onboarding'
import { Home, Progress, Scenarios, Settings, Summary, Vocab } from './Screens'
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
  const [screen, setScreen] = useState<Screen>('onboard')
  const [name, setName] = useState('Minh')
  const [level, setLevel] = useState<Level>('B1')
  const [scenario, setScenario] = useState<Scenario | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [fixOn, setFixOn] = useState(true)
  // Demo mode fakes the voice backend; it starts on until VITE_BOT_URL is configured.
  const [demo, setDemo] = useState(!config.botUrl)

  const start = (s: Scenario) => (setScenario(s), setScreen('chat'))
  const active = (k: Screen) => screen === k || (k === 'scen' && (screen === 'chat' || screen === 'summary'))

  return (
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
            <div className="avatar" style={{ width: 32, height: 32, fontSize: 13 }}>{name.slice(0, 2).toUpperCase()}</div>
            <div><div style={{ fontSize: 13, fontWeight: 500 }}>{name}</div><div style={{ fontSize: 11, color: 'var(--color-neutral-400)' }}>Level {level}</div></div>
          </div>
        </aside>
      )}
      <main>
        {screen === 'onboard' && <Onboarding name={name} setName={setName} onDone={(l) => (setLevel(l), setScreen('home'))} />}
        {screen === 'home' && <Home name={name} level={level} onStart={start} goScen={() => setScreen('scen')} />}
        {screen === 'scen' && <Scenarios onStart={start} />}
        {screen === 'chat' && scenario && (
          <Chat key={scenario.id} scenario={scenario} level={level} demo={demo} fixOn={fixOn} setFixOn={setFixOn} onEnd={(r) => (setResult(r), setScreen('summary'))} />
        )}
        {screen === 'summary' && result && <Summary result={result} goScen={() => setScreen('scen')} goHome={() => setScreen('home')} goVocab={() => setScreen('vocab')} />}
        {screen === 'vocab' && <Vocab />}
        {screen === 'progress' && <Progress level={level} />}
        {screen === 'settings' && <Settings fixOn={fixOn} demo={demo} setDemo={setDemo} replay={() => setScreen('onboard')} />}
      </main>
    </div>
  )
}

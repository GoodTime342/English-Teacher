import { useMemo, useState } from 'react'
import type { Backend } from './backend'
import { Pending, useLoad } from './hooks'
import { useI18n } from './i18n'
import Segmented from './Segmented'
import ShadowModal from './ShadowModal'
import { BY_LEVEL, SHADOW_LEVELS, cleanSentence, fromWords, type ShadowLevel } from './shadow'

type Tab = 'mine' | 'levels' | 'text'
const SHOWN = 30

/** Shadowing practice: pick a sentence (an example of one of your words, one for your level, or your own), listen, and say it along with
 *  the voice. */
export default function Shadowing({ backend, sub, onSub }: { backend: Backend; sub: string | null; onSub: (s: string | null) => void }) {
  const { t } = useI18n()
  const tab: Tab = sub === 'levels' || sub === 'text' ? sub : 'mine' // the tab is in the address (/shadowing/levels)
  const setTab = (v: Tab) => onSub(v === 'mine' ? null : v)
  const [sentence, setSentence] = useState<string | null>(null)
  const go = (s: string) => (
    <button type="button" className="btn btn-secondary" data-shadow-practise={s} aria-label={`${t('shadow.practise')}: ${s}`} onClick={() => setSentence(s)} style={{ padding: '6px 12px', marginLeft: 'auto' }}><i className="ph ph-waveform" />{t('shadow.practise')}</button>
  )
  return (
    <div data-shadowing style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div>
        <h6 style={{ color: 'var(--color-accent)', margin: '0 0 8px' }}>{t('shadow.kicker')}</h6>
        <h1 style={{ margin: 0 }}>{t('shadow.title')}</h1>
        <p style={{ color: 'var(--color-neutral-400)', maxWidth: 560, margin: '8px 0 0' }}>{t('shadow.intro')}</p>
      </div>
      <div style={{ alignSelf: 'flex-start' }}>
        <Segmented wrap label={t('shadow.title')} value={tab} onChange={setTab} options={[{ value: 'mine', label: t('shadow.tabMine') }, { value: 'levels', label: t('shadow.tabLevels') }, { value: 'text', label: t('shadow.tabText') }]} />
      </div>
      {tab === 'mine' && <Mine backend={backend} go={go} />}
      {tab === 'levels' && <Levels go={go} />}
      {tab === 'text' && <Own go={go} />}
      {sentence && <ShadowModal backend={backend} sentence={sentence} onClose={() => setSentence(null)} />}
    </div>
  )
}

type Go = { go: (s: string) => React.ReactNode }

const line = (key: string, children: React.ReactNode) => (
  <div key={key} data-shadow-row style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderBottom: '1px solid var(--color-divider)', flexWrap: 'wrap' }}>{children}</div>
)

function Mine({ backend, go }: { backend: Backend } & Go) {
  const { t } = useI18n()
  const list = useLoad(() => backend.vocab())
  const [more, setMore] = useState(SHOWN)
  const items = useMemo(() => fromWords(list.data?.words ?? []), [list.data])
  if (!list.data) return <Pending error={list.error} reload={list.reload} />
  return (
    <div data-shadow-mine style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {items.length === 0 && <div className="card-meta">{t('shadow.emptyMine')}</div>}
      <div className="card elev-sm" style={{ padding: '4px 16px', gap: 0 }}>
        {items.slice(0, more).map((i) => line(i.sentence, <><span style={{ flex: '1 1 260px', fontSize: 15 }}>{i.sentence}</span><span className="tag tag-neutral">{i.word}</span>{go(i.sentence)}</>))}
      </div>
      {items.length > more && <div><button className="btn btn-ghost" onClick={() => setMore(more + SHOWN)}>{t('pron.more', { n: items.length - more })}</button></div>}
    </div>
  )
}

function Levels({ go }: Go) {
  const { t } = useI18n()
  const [level, setLevel] = useState<ShadowLevel>('A2')
  return (
    <div data-shadow-levels style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ alignSelf: 'flex-start' }}><Segmented wrap label={t('shadow.tabLevels')} value={level} onChange={setLevel} options={SHADOW_LEVELS.map((l) => ({ value: l, label: l }))} /></div>
      <div className="card elev-sm" style={{ padding: '4px 16px', gap: 0 }}>
        {BY_LEVEL[level].map((s) => line(s, <><span style={{ flex: '1 1 260px', fontSize: 15 }}>{s}</span>{go(s)}</>))}
      </div>
    </div>
  )
}

function Own({ go }: Go) {
  const { t } = useI18n()
  const [text, setText] = useState('')
  const ok = cleanSentence(text)
  return (
    <div data-shadow-text style={{ display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 560 }}>
      <label htmlFor="shadow-text" style={{ fontSize: 13 }}>{t('pron.textLabel')}</label>
      <textarea id="shadow-text" className="input" value={text} maxLength={160} rows={2} onChange={(e) => setText(e.target.value)} placeholder={t('pron.textPh')} style={{ borderRadius: 18, padding: 12 }} />
      {text.trim() && !ok && <div role="alert" style={{ fontSize: 12, color: 'var(--color-danger)' }}>{t('pron.textBad')}</div>}
      <div style={{ display: 'flex' }}>{ok ? go(ok) : <button className="btn btn-secondary" disabled><i className="ph ph-waveform" />{t('shadow.practise')}</button>}</div>
    </div>
  )
}

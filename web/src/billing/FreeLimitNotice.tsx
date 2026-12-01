import { useEffect, useState } from 'react'
import { FREE_LIMIT_EVENT } from '../backend'
import { useI18n, type Key } from '../i18n'

const WHAT: Record<string, Key> = { speak: 'bill.limit.speak', pron: 'bill.limit.pron', assistant: 'bill.limit.assistant', newword: 'bill.limit.newword', look: 'bill.limit.look' }

/** A small card that offers Premium when the server refuses a free learner (402 free_limit_<kind>), whichever screen asked. */
export default function FreeLimitNotice({ onUpgrade }: { onUpgrade: () => void }) {
  const { t } = useI18n()
  const [kind, setKind] = useState<string | null>(null)
  useEffect(() => {
    const on = (e: Event) => setKind(String((e as CustomEvent).detail))
    window.addEventListener(FREE_LIMIT_EVENT, on)
    return () => window.removeEventListener(FREE_LIMIT_EVENT, on)
  }, [])
  if (!kind || !WHAT[kind]) return null
  return (
    <div className="card elev-md" role="alert" data-free-limit style={{ position: 'fixed', left: '50%', bottom: 24, transform: 'translateX(-50%)', zIndex: 95, padding: 16, gap: 10, maxWidth: 'min(440px, calc(100vw - 32px))' }}>
      <strong>{t(WHAT[kind])}</strong>
      <span style={{ color: 'var(--color-neutral-400)' }}>{t(kind === 'look' ? 'bill.limit.lookText' : 'bill.limit.text')}</span>
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" className="btn btn-primary" onClick={() => (setKind(null), onUpgrade())}><i className="ph ph-crown" />{t('bill.limit.cta')}</button>
        <button type="button" className="btn btn-ghost" onClick={() => setKind(null)}>{t('bill.limit.later')}</button>
      </div>
    </div>
  )
}

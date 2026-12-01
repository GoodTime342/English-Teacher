import { useCallback, useEffect, useState } from 'react'
import type { Backend } from '../backend'
import { useI18n } from '../i18n'
import type { LlmStatus } from '../types'

/** A small light next to the version: green when the language model (Gemini) answered last time, red when it is not set up or
 *  failed (hover for why). Asked when the page opens, every two minutes and when the tab comes back into view. */
export default function LlmDot({ backend }: { backend: Backend }) {
  const { t } = useI18n()
  const [status, setStatus] = useState<LlmStatus | null>(null)
  const load = useCallback(() => backend.llmStatus().then(setStatus, () => setStatus({ configured: false, ok: false, model: '', detail: 'unreachable' })), [backend])
  useEffect(() => {
    load()
    const every = window.setInterval(load, 120_000)
    window.addEventListener('focus', load)
    return () => {
      window.clearInterval(every)
      window.removeEventListener('focus', load)
    }
  }, [load])
  if (!status) return null
  const why = status.ok ? t('llm.ok', { model: status.model }) : status.detail === 'no_key' ? t('llm.noKey') : status.detail === 'offline' || status.detail === 'unreachable' ? t('llm.offline') : t('llm.failed', { why: status.detail })
  return <span className="llm-dot" data-llm-dot={status.ok ? 'ok' : 'down'} role="img" aria-label={why} title={why} />
}

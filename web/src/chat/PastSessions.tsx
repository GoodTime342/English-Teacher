// Reading finished practice chats again: the list of a scenario's past sessions, and one session with every line said, the corrections
// and the teacher's verdict. Opened from the chat's header ("Past sessions") and from the progress page's recent conversations.
import { useState } from 'react'
import type { Backend } from '../backend'
import { useI18n } from '../i18n'
import Modal from '../ui/Modal'
import { useLoad } from '../ui/hooks'
import { Pending } from '../ui/Pending'

const tone = (n: number) => (n >= 80 ? 'ok' : n >= 60 ? 'warn' : 'bad')
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`

function ScoreTag({ score }: { score: number | null }) {
  return score === null ? <span className="card-meta">–</span> : <span className={`tag tag-${tone(score)}`}>{score}</span>
}

/** One finished session: when, how long, the score and verdict, then the conversation with its corrections. */
export function SessionReview({ backend, id }: { backend: Backend; id: string }) {
  const { t, locale } = useI18n()
  const { data, error, reload } = useLoad(() => backend.sessionDetail(id))
  if (!data) return <Pending error={error} reload={reload} />
  const when = data.ended_at ? new Date(data.ended_at).toLocaleString(locale, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''
  return (
    <div data-session-review={id} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        <ScoreTag score={data.score} />
        <span className="card-meta">{when} · {clock(data.seconds)}</span>
      </div>
      {data.analysis && (
        <div>
          <div style={{ fontWeight: 600 }}>{data.analysis.title}</div>
          {data.analysis.notes && <div className="card-meta" style={{ display: 'block', marginTop: 4 }}>{data.analysis.notes}</div>}
        </div>
      )}
      <div className="msgs" data-review-msgs style={{ maxHeight: 'min(56vh, 520px)', overflowY: 'auto', padding: 4 }}>
        {data.messages.length === 0 && <div className="card-meta">{t('past.noLines')}</div>}
        {data.messages.map((m, i) => (
          <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: m.role === 'user' ? 'flex-end' : 'flex-start' }}>
            <div className={`bubble ${m.role === 'user' ? 'me' : 'ai'}`}>{m.text}</div>
            {m.fix && (
              <div className="fixbox">
                <div><s>{m.fix.wrong}</s> <i className="ph ph-arrow-right" />{' '}<b>{m.fix.right}</b></div>
                {m.fix.why && <div style={{ fontSize: 13 }}>{m.fix.why}</div>}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

/** The finished sessions of one scenario, newest first; picking one shows it, and Back returns to the list. */
export function PastSessionsModal({ backend, scenarioId, onClose }: { backend: Backend; scenarioId: string; onClose: () => void }) {
  const { t, locale } = useI18n()
  const [open, setOpen] = useState<string | null>(null)
  const { data, error, reload } = useLoad(() => backend.pastSessions(scenarioId))
  const fmt = (iso: string) => new Date(iso).toLocaleString(locale, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  return (
    <Modal title={t('past.title')} onClose={onClose} width={680}>
      {open ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <button type="button" className="btn btn-ghost" data-past-back onClick={() => setOpen(null)} style={{ alignSelf: 'flex-start', padding: '2px 8px' }}><i className="ph ph-arrow-left" />{t('past.back')}</button>
          <SessionReview backend={backend} id={open} />
        </div>
      ) : !data ? (
        <Pending error={error} reload={reload} />
      ) : data.length === 0 ? (
        <div className="empty" data-past-none><i className="ph ph-chats-circle" />{t('past.none')}</div>
      ) : (
        <div data-past-list style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 'min(60vh, 520px)', overflowY: 'auto' }}>
          {data.map((s) => (
            <button key={s.id} type="button" className="btn btn-ghost" data-past-open={s.id} onClick={() => setOpen(s.id)} style={{ justifyContent: 'space-between', textAlign: 'left', padding: '8px 10px', gap: 12 }}>
              <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                <span style={{ fontSize: 14 }}>{fmt(s.ended_at)}</span>
                <span className="card-meta" style={{ fontSize: 12 }}>{clock(s.seconds)}</span>
              </span>
              <ScoreTag score={s.score} />
            </button>
          ))}
        </div>
      )}
    </Modal>
  )
}

/** One finished session on its own (the progress page's recent conversations). */
export function SessionReviewModal({ backend, id, title, onClose }: { backend: Backend; id: string; title: string; onClose: () => void }) {
  return (
    <Modal title={title} onClose={onClose} width={680}>
      <SessionReview backend={backend} id={id} />
    </Modal>
  )
}

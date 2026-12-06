import { useState } from 'react'
import './study.css'

/** The bar on top of a study screen: a close button, a bar for how far along the learner is, and the count. `done` of `total`; `green` for
 *  learning new words (a review is in the accent colour). Extra attributes go on the close button (the pages' tests find it by them). */
export default function StudyTop({ done, total, label, exitLabel, onExit, green = false, exitAttrs = {} }: { done: number; total: number; label: string; exitLabel: string; onExit: () => void; green?: boolean; exitAttrs?: Record<string, string | boolean> }) {
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 100 // nothing to do: the bar is full
  return (
    <div className="study-top" data-study-top>
      <button type="button" className="study-close" aria-label={exitLabel} title={exitLabel} onClick={onExit} {...exitAttrs}><i className="ph ph-x" aria-hidden /></button>
      <div className={`study-bar${green ? ' ok' : ''}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={Math.min(done, total)}><span style={{ width: `${pct}%` }} /></div>
      {total > 0 && <span className="study-count" aria-hidden>{Math.min(done, total)} / {total}</span>}
    </div>
  )
}

/** The bar of a review session, from the words still left: the most that were left at once is the session's size, so the bar fills as words
 *  are done (a word answered wrong goes to the back of the queue and keeps the count where it is). Mounted once per session. */
export function ReviewTop({ left, ...rest }: { left: number } & Omit<Parameters<typeof StudyTop>[0], 'done' | 'total'>) {
  const [size, setSize] = useState(left)
  if (left > size) setSize(left) // the session grew ("review more"): adjusting state while rendering, as React's docs show for values from earlier renders
  const total = Math.max(size, left)
  return <StudyTop done={total - left} total={total} {...rest} />
}

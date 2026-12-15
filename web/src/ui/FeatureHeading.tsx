import type { ReactNode } from 'react'

export default function FeatureHeading({ icon, tone, children, action }: {
  icon: string
  tone: 'blue' | 'lilac' | 'mint' | 'peach'
  children: ReactNode
  action?: ReactNode
}) {
  return (
    <header className="page-head feature-heading" data-feature-tone={tone}>
      <span className="feature-heading-icon" aria-hidden><i className={`ph ph-${icon}`} /></span>
      <div className="feature-heading-copy">{children}</div>
      {action && <div className="feature-heading-action">{action}</div>}
    </header>
  )
}

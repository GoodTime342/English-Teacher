import type { CSSProperties, ReactNode } from 'react'
import { useI18n } from '../i18n'
import Logo from './Logo'

/** The name as a wordmark: "Parla" (Italian for "speak") in ink and "vo" in the accent, always in the display font, whatever the
 *  language of the page. Screen readers hear "Parlavo". */
export function Wordmark() {
  return (
    <span className="wordmark" aria-label="Parlavo">
      <span aria-hidden>Parla<span className="wordmark-end">vo</span></span>
    </span>
  )
}

/** The logo and name (and, in the sidebar, the language model's status light).
 *  `large` is the sign-in lockup: a big mark, the name in the heading font and the line under it. */
export default function Brand({ style, children, large = false, onClick }: { style?: CSSProperties; children?: ReactNode; large?: boolean; onClick?: () => void }) {
  const { t } = useI18n()
  if (large) {
    return (
      <div className="brand-large" style={style} data-brand-large>
        <Logo size={64} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
          <span className="brand-large-name"><Wordmark /></span>
          <span className="brand-large-tag">{t('brand.tag')}</span>
        </div>
      </div>
    )
  }
  const mark = (
    <>
      <Logo size={26} />
      <Wordmark />
    </>
  )
  return (
    <div className="brand" style={style}>
      {onClick ? (
        <button type="button" className="brand-btn" onClick={onClick} aria-label="Parlavo">
          {mark}
        </button>
      ) : mark}
      {children}
    </div>
  )
}

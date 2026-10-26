import type { CSSProperties, ReactNode } from 'react'
import { useI18n } from './i18n'
import Logo from './Logo'
import { VERSION } from './version'

/** The logo and name, with the app version in small type beside it (and, in the sidebar, the language model's status light).
 *  `large` is the sign-in lockup: a big mark, the name in the heading font and the line under it. */
export default function Brand({ style, children, large = false }: { style?: CSSProperties; children?: ReactNode; large?: boolean }) {
  const { t } = useI18n()
  if (large) {
    return (
      <div className="brand-large" style={style} data-brand-large>
        <Logo size={64} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
          <span className="brand-large-name">Talkwise <span className="ver" title={`Version ${VERSION}`} data-version>v{VERSION}</span></span>
          <span className="brand-large-tag">{t('brand.tag')}</span>
        </div>
      </div>
    )
  }
  return (
    <div className="brand" style={style}>
      <Logo size={26} />
      Talkwise
      <span className="ver" title={`Version ${VERSION}`} data-version>v{VERSION}</span>
      {children}
    </div>
  )
}

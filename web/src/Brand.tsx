import type { CSSProperties, ReactNode } from 'react'
import { VERSION } from './version'

/** The logo and name, with the app version in small type beside it (and, in the sidebar, the language model's status light). */
export default function Brand({ style, children }: { style?: CSSProperties; children?: ReactNode }) {
  return (
    <div className="brand" style={style}>
      <i className="ph ph-waveform" />
      Talkwise
      <span className="ver" title={`Version ${VERSION}`} data-version>v{VERSION}</span>
      {children}
    </div>
  )
}

import type { CSSProperties } from 'react'
import { VERSION } from './version'

/** The logo and name, with the app version in small type beside it. */
export default function Brand({ style }: { style?: CSSProperties }) {
  return (
    <div className="brand" style={style}>
      <i className="ph ph-waveform" />
      Talkwise
      <span className="ver" title={`Version ${VERSION}`} data-version>v{VERSION}</span>
    </div>
  )
}

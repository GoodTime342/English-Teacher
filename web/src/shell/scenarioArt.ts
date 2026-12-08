import type { CSSProperties } from 'react'

// The picture on a scenario card: one flat illustration per scenario (src/assets/scenarios/<id>.svg, 358×112, drawn on the design canvas
// "Parlavo — sky themes", board "Scenario pictures"), shown over the scenario's own colour and cropped from the right when the card is
// narrower. A scenario without a file keeps the plain shapes. To add one, drop <id>.svg in the folder and give it a colour below.
const FILES = import.meta.glob('../assets/scenarios/*.svg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>

const ART: Record<string, string> = Object.fromEntries(Object.entries(FILES).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -4), url]))

/** The colour behind each picture: the picture's own background, so a card wider than the picture still reads as one piece. */
const COLOUR: Record<string, string> = {
  family: '#FF6F91', intro: '#FFC83D', routine: '#38BDF8',
  directions: '#22C3A6', doctor: '#A78BFA', shopping: '#12B886', train: '#6366F1',
  cafe: '#FF8A5B', colleague: '#22B8CF', complaint: '#FF9F43', hotel: '#FF5FA2', weekend: '#A3E635',
  deadline: '#FF6B6B', interview: '#8B6CFF', presentation: '#FBBF24', renting: '#60A5FA',
  feedback: '#2DD4BF', news: '#FB923C', remote: '#3D8BFF',
  pitch: '#A855F7',
}

/** The style for a card's band when the scenario has a picture (the CSS reads --scen-c and --scen-art), or null when it has none. */
export function scenarioArt(id: string): CSSProperties | null {
  const url = ART[id]
  if (!url) return null
  return { '--scen-c': COLOUR[id] ?? '#3D8BFF', '--scen-art': `url("${url}")` } as CSSProperties
}

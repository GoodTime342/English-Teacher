import { splitWords, type Progress } from './karaoke'

const GREEN = '#2e9e5b'

/** A sentence whose words turn green as they are said: the finished ones fully, the one being said filling up from the left. */
export default function KaraokeText({ text, progress }: { text: string; progress: Progress }) {
  const words = splitWords(text)
  return (
    <span data-karaoke data-done={progress.done}>
      {words.map((w, i) => {
        const done = i < progress.done
        const now = i === progress.current
        const style = done
          ? { color: GREEN }
          : now
            ? { backgroundImage: `linear-gradient(90deg, ${GREEN} ${Math.round(progress.fraction * 100)}%, currentColor ${Math.round(progress.fraction * 100)}%)`, WebkitBackgroundClip: 'text', backgroundClip: 'text', WebkitTextFillColor: 'transparent' }
            : undefined
        return (
          <span key={i}>
            <span data-kword={i} data-state={done ? 'done' : now ? 'now' : 'todo'} style={{ transition: 'color .15s', ...style }}>{w.text}</span>
            {i < words.length - 1 ? ' ' : ''}
          </span>
        )
      })}
    </span>
  )
}

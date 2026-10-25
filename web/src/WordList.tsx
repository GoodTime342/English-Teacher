import { useMemo, useState } from 'react'
import { useI18n, type Key } from './i18n'
import Segmented from './Segmented'
import type { VocabWord } from './types'
import { POS_LIST } from './wordForm'

/** Every word on the learner's list, with its part of speech, level, meaning and status. Search, or show only the ones they added. */
export default function WordList({ words, onRemove }: { words: VocabWord[]; onRemove: (w: VocabWord) => void }) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<'all' | 'mine'>('all')
  const mine = words.filter((w) => w.custom)
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (scope === 'mine' ? mine : words)
      .filter((w) => !q || w.word.toLowerCase().includes(q) || w.definition.toLowerCase().includes(q))
      .sort((a, b) => a.word.localeCompare(b.word) || a.pos.localeCompare(b.pos))
  }, [words, mine, query, scope])
  const pos = (p: string) => ((POS_LIST as readonly string[]).includes(p) ? t(`pos.${p}` as Key) : p)

  return (
    <div data-word-list style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <input className="input" type="search" aria-label={t('list.search')} placeholder={t('list.search')} value={query} onChange={(e) => setQuery(e.target.value)} style={{ flex: '1 1 200px', maxWidth: 320 }} />
        <Segmented label={t('vocab.tabList')} value={scope} onChange={setScope} options={[{ value: 'all', label: t('list.all', { n: words.length }) }, { value: 'mine', label: t('list.mine', { n: mine.length }) }]} />
      </div>
      <div className="card elev-sm" style={{ padding: '4px 16px', gap: 0 }}>
        {shown.length === 0 && <div data-empty style={{ padding: '14px 0', color: 'var(--color-neutral-400)' }}>{t(scope === 'mine' && !query ? 'list.emptyMine' : 'list.empty')}</div>}
        {shown.map((w) => (
          <div key={w.id} data-word-row={w.word} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', justifyContent: 'space-between', padding: '12px 0', borderBottom: '1px solid var(--color-divider)' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                <span style={{ fontSize: 16, fontWeight: 500 }}>{w.word}</span>
                {w.pos && <span data-pos style={{ fontSize: 12, fontStyle: 'italic', color: 'var(--color-neutral-400)' }}>{pos(w.pos)}</span>}
                <span className="tag tag-neutral">{w.level}</span>
                {w.custom && <span className="tag tag-neutral" data-mine>{t('vocab.mine')}</span>}
              </div>
              {w.definition && <div style={{ fontSize: 13, overflowWrap: 'anywhere' }}>{w.definition}</div>}
              {w.example && <div style={{ fontSize: 12, color: 'var(--color-accent-300)', overflowWrap: 'anywhere' }}>“{w.example}”</div>}
            </div>
            <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexShrink: 0 }}>
              <span style={{ fontSize: 12, color: w.status === 'learned' ? 'var(--color-accent-300)' : 'var(--color-neutral-400)' }}>{t(`vocab.${w.status}` as Key)}</span>
              {w.custom && <button className="btn btn-ghost" aria-label={t('vocab.remove', { word: w.word })} onClick={() => onRemove(w)}><i className="ph ph-trash" /></button>}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

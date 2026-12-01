import { highlight, senses, type WordGroup } from './dictionary'
import { useI18n, type Key } from '../i18n'
import type { DictionaryWord } from '../types'
import PronounceButtons from '../audio/PronounceButtons'
import { POS_LIST } from './wordForm'
import { levelText, levelTitle } from './levelText'

/** One word as the lookup shows it: the word, its sound, and for each part of speech a row for the English meaning and one for each
 *  Vietnamese meaning. Tapping a row picks that meaning to add (`which`: its number, or `'en'` for the English one); a row already in the
 *  learner's list shows a tick. `matchedQuery`: a Vietnamese search, whose hits are marked in the meanings. */
export default function WordDetail({ group: g, busyId = null, matchedQuery = '', onPick }: { group: WordGroup; busyId?: number | null; matchedQuery?: string; onPick: (entry: DictionaryWord, which: number | 'en', kept: boolean) => void }) {
  const { t } = useI18n()
  const pos = (p: string) => ((POS_LIST as readonly string[]).includes(p) ? t(`pos.${p}` as Key) : p)
  return (
    <div data-dict-word={g.word} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', padding: '14px 0' }}>
      {g.image && <img src={g.image} alt="" loading="lazy" referrerPolicy="no-referrer" width={56} height={56} style={{ width: 56, height: 56, objectFit: 'contain', background: '#fff', padding: 3, borderRadius: 12, flexShrink: 0 }} />}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0, flex: 1 }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 20 }}>{g.word}</span>
          {g.phonetic && <span data-dict-ipa style={{ fontSize: 13, color: 'var(--color-neutral-400)' }}>{g.phonetic}</span>}
          <PronounceButtons word={g.word} />
        </div>
        {g.entries.map((w) => {
          const list = senses(w.definition_vi)
          const enKept = w.in_my_list && !!w.definition && w.my_definition === w.definition
          const row = (key: string, kept: boolean, which: number | 'en', body: React.ReactNode, attr: Record<string, string | number | boolean>) => (
            <li key={key} {...attr} data-kept={kept} style={{ listStyle: 'none' }}>
              <button type="button" disabled={busyId === w.id} onClick={() => onPick(w, which, kept)} aria-label={t(kept ? 'addm.edit' : 'addm.addMeaning')} style={{ display: 'flex', width: '100%', gap: 10, alignItems: 'flex-start', justifyContent: 'space-between', textAlign: 'left', padding: '8px 0', border: 0, background: 'transparent', color: 'inherit', font: 'inherit', fontSize: 15, lineHeight: 1.4, cursor: 'pointer' }}>
                <span style={{ overflowWrap: 'anywhere' }}>{body}</span>
                <i className={`ph ${kept ? 'ph-check-circle' : 'ph-plus-circle'}`} style={{ fontSize: 22, flexShrink: 0, color: kept ? 'var(--color-accent)' : 'var(--color-neutral-400)' }} />
              </button>
            </li>
          )
          return (
            <div key={w.id} data-dict-row={`${w.word}|${w.pos}`} style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                {w.pos && <span data-dict-pos style={{ fontSize: 12, fontWeight: 600, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--color-neutral-400)' }}>{pos(w.pos)}</span>}
                {w.level && <span className="tag tag-neutral" title={levelTitle(w, t('level.estimated'), t('level.estimatedAi'))}>{levelText(w)}</span>}
              </div>
              <ul data-dict-vi style={{ margin: 0, padding: 0 }}>
                {w.definition && row('en', enKept, 'en', w.definition, { 'data-dict-en': true })}
                {list.map((m, i) => row(`vi${i}`, w.in_my_list && !enKept && (w.my_senses == null || w.my_senses.includes(i)), i, matchedQuery ? highlight(m, matchedQuery).map((x, j) => (x.hit ? <mark key={j} data-dict-hit style={{ background: 'color-mix(in srgb, var(--color-accent) 28%, transparent)', color: 'inherit', borderRadius: 4 }}>{x.text}</mark> : x.text)) : m, { 'data-dict-sense': i }))}
              </ul>
            </div>
          )
        })}
      </div>
    </div>
  )
}

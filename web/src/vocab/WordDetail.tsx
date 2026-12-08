import { highlight, senses, type WordGroup } from './dictionary'
import { useI18n, type Key } from '../i18n'
import type { DictionaryWord } from '../types'
import PronounceButtons from '../audio/PronounceButtons'
import { POS_LIST } from './wordForm'
import { levelText, levelTitle } from './levelText'
import './study.css'

/** One word as the lookup shows it: the word, its sound, and for each part of speech a row for the English meaning and one for each
 *  Vietnamese meaning. Tapping a row picks that meaning to add (`which`: its number, or `'en'` for the English one); a row already in the
 *  learner's list shows a tick. `matchedQuery`: a Vietnamese search, whose hits are marked in the meanings. */
export default function WordDetail({ group: g, busyId = null, matchedQuery = '', onPick }: { group: WordGroup; busyId?: number | null; matchedQuery?: string; onPick: (entry: DictionaryWord, which: number | 'en', kept: boolean) => void }) {
  const { t } = useI18n()
  const pos = (p: string) => ((POS_LIST as readonly string[]).includes(p) ? t(`pos.${p}` as Key) : p)
  return (
    <div data-dict-word={g.word} className="dict-word">
      <div className="dict-word-head">
        <div className="who">
          <h3 className="dict-word-title">{g.word}</h3>
          <div className="study-sound">
            {g.phonetic && <span data-dict-ipa className="study-ipa" style={{ fontSize: 15 }}>{g.phonetic}</span>}
            <PronounceButtons word={g.word} />
          </div>
        </div>
        {g.image && <img src={g.image} alt="" loading="lazy" referrerPolicy="no-referrer" className="dict-word-pic" />}
      </div>
      <p className="dict-help">{t('study2.pickMeaning')}</p>
      {g.entries.map((w) => {
        const list = senses(w.definition_vi)
        const enKept = w.in_my_list && !!w.definition && w.my_definition === w.definition
        const row = (key: string, kept: boolean, which: number | 'en', body: React.ReactNode, attr: Record<string, string | number | boolean>) => (
          <li key={key} {...attr} data-kept={kept}>
            <button type="button" className={`dict-sense${kept ? ' kept' : ''}${which === 'en' ? ' en' : ''}`} disabled={busyId === w.id} onClick={() => onPick(w, which, kept)} aria-label={t(kept ? 'addm.edit' : 'addm.addMeaning')}>
              <span style={{ overflowWrap: 'anywhere' }}>{body}</span>
              <i className={`${kept ? 'ph-fill ph-check-circle' : 'ph ph-plus-circle'}`} aria-hidden />
            </button>
          </li>
        )
        return (
          <div key={w.id} data-dict-row={`${w.word}|${w.pos}`} style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            <div className="dict-pos">
              {w.pos && <span data-dict-pos className="dict-pos-name">{pos(w.pos)}</span>}
              {w.level && <span className="study-chip dark" title={levelTitle(w, t('level.estimated'), t('level.estimatedAi'))}>{levelText(w)}</span>}
            </div>
            <ul data-dict-vi className="dict-senses">
              {w.definition && row('en', enKept, 'en', w.definition, { 'data-dict-en': true })}
              {list.map((m, i) => row(`vi${i}`, w.in_my_list && !enKept && (w.my_senses == null || w.my_senses.includes(i)), i, matchedQuery ? highlight(m, matchedQuery).map((x, j) => (x.hit ? <mark key={j} data-dict-hit style={{ background: 'color-mix(in srgb, var(--color-accent) 28%, transparent)', color: 'inherit', borderRadius: 4 }}>{x.text}</mark> : x.text)) : m, { 'data-dict-sense': i }))}
            </ul>
          </div>
        )
      })}
    </div>
  )
}

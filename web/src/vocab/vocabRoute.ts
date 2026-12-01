// How the parts of the Vocabulary page map to the address segment after /vocabulary (see route.ts). Pure, so it is tested on its own
// (vocabRoute.test.ts).
import type { VocabView } from './VocabHome'

const VIEW: Record<string, VocabView> = { learn: 'learn', review: 'cards', words: 'list', sets: 'sets', quiz: 'quiz', plan: 'plan', settings: 'settings' }
const SUB: Record<VocabView, string | null> = { home: null, learn: 'learn', cards: 'review', list: 'words', sets: 'sets', quiz: 'quiz', plan: 'plan', settings: 'settings' }

/** The view an address segment stands for (the overview when there is none). A word set (sets/<id>) is the sets view. */
export const viewOf = (sub: string | null): VocabView => VIEW[(sub ?? '').split('/')[0]] ?? 'home'

/** The address segment of a view (none for the overview). */
export const subOf = (view: VocabView): string | null => SUB[view]

/** The id of the word set the address opens, if it opens one. */
export const packOf = (sub: string | null): string | null => /^sets\/([A-Za-z0-9_-]{1,60})$/.exec(sub ?? '')?.[1] ?? null

/** The segment for a word set, or for the list of sets when there is none. */
export const subForPack = (id: string | null): string => (id ? `sets/${id}` : 'sets')

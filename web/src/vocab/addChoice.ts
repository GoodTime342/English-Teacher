// Adding a word from the dictionary after looking at its meanings (AddMeaning.tsx): which meanings the learner keeps, and the
// definition and example as they want them. Pure, so it is tested (addChoice.test.ts).
import { senses as splitSenses } from './dictionary.ts'
import type { DictionaryWord } from '../types.ts'

export type Choice = { senses: number[] | null; definition: string; example: string }

/** What is sent when a dictionary word is added: the choice above, and the part of speech, level and picture the learner gave it. */
export type AddChoice = Choice & { pos?: string; level?: string; image_url?: string; image_credit?: string; image_key?: string; remove_image?: boolean }

/** The picture the learner has picked in the add box: from the web search (kept by the server when they add), one they uploaded (already in
 *  storage under `file`), or the one they already have (`keep`). */
export type Pic = { kind: 'web'; url: string; thumb: string; credit: string } | { kind: 'upload'; file: string; preview: string } | { kind: 'keep'; preview: string }

/** The picture part of what is sent: a web picture by its address and credit, an uploaded one by its storage name, nothing when the learner
 *  kept theirs, and `remove_image` when they took away the one they had. */
export function pictureChoice(pic: Pic | null, hadOwn: boolean): Pick<AddChoice, 'image_url' | 'image_credit' | 'image_key' | 'remove_image'> {
  if (!pic) return hadOwn ? { remove_image: true } : {}
  if (pic.kind === 'web') return { image_url: pic.url, image_credit: pic.credit }
  if (pic.kind === 'upload') return { image_key: pic.file }
  return {}
}

/** The part of speech and level to send: only what the learner changed from the dictionary's (a blank level stays blank). */
export function posLevelChoice(entry: Pick<DictionaryWord, 'pos' | 'level'>, pos: string, level: string): Pick<AddChoice, 'pos' | 'level'> {
  return { ...(pos && pos !== entry.pos ? { pos } : {}), ...(level && level !== entry.level ? { level } : {}) }
}

/** The numbers of the meanings the box starts with: for a new word all of them, or only the one whose + was pressed; for a word already
 *  in the list those the learner kept, plus the one whose + was pressed. */
export function pickedFor(entry: Pick<DictionaryWord, 'definition_vi' | 'my_senses' | 'in_my_list'>, only?: number): number[] {
  const all = splitSenses(entry.definition_vi).map((_, i) => i)
  const have = entry.in_my_list ? (entry.my_senses ?? all) : []
  if (only !== undefined && all.includes(only)) return [...new Set([...have, only])].sort((a, b) => a - b) // the meaning whose + was pressed, with the ones already kept
  return entry.in_my_list ? have : all
}

/** The meanings written as one text, in order: what the definition box holds until the learner types in it. */
export function textFor(all: string[], picked: number[]): string {
  return [...new Set(picked)].sort((a, b) => a - b).map((i) => all[i]).filter(Boolean).join('; ')
}

/** What is sent when the learner saves: the meanings kept (none named when they kept all) and the texts as written. */
export function toChoice(all: string[], picked: number[], definition: string, example: string): Choice {
  const keep = [...new Set(picked)].filter((i) => i >= 0 && i < all.length).sort((a, b) => a - b)
  return { senses: all.length > 1 && keep.length > 0 && keep.length < all.length ? keep : null, definition: definition.trim(), example: example.trim() }
}

/** What the definition box starts with: the learner's own wording when they have one, else the chosen meanings, else the English meaning. */
export function startDefinition(entry: Pick<DictionaryWord, 'definition' | 'definition_vi' | 'my_definition' | 'my_senses' | 'in_my_list'>, only?: number): string {
  if (entry.my_definition && only === undefined) return entry.my_definition
  const all = splitSenses(entry.definition_vi)
  return all.length ? textFor(all, pickedFor(entry, only)) : entry.definition
}

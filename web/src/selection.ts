// Looking up whatever the learner selects in a text: what a selection may be, and the spellings to try in the dictionary. Pure, so it is
// tested on its own (selection.test.ts).

export const MAX_WORDS = 4
const MAX_CHARS = 48

/** The text of a selection when it is something to look up (English letters, up to four words), else null: a stray click, a sentence,
 *  a number, or text in another language. Quotes and punctuation around it are dropped. */
export function cleanSelection(raw: string): string | null {
  const text = raw.replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim().replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '')
  if (!text || text.length > MAX_CHARS || !/^[A-Za-z]+(?:['-]?[A-Za-z]+)*(?: [A-Za-z]+(?:['-]?[A-Za-z]+)*)*$/.test(text)) return null
  return text.split(' ').length <= MAX_WORDS ? text : null
}

const VOWEL = /[aeiou]/

const IRREGULAR: Record<string, string> = {
  was: 'be', were: 'be', been: 'be', am: 'be', is: 'be', are: 'be', had: 'have', has: 'have', did: 'do', done: 'do', does: 'do', went: 'go', gone: 'go', goes: 'go',
  took: 'take', taken: 'take', made: 'make', said: 'say', came: 'come', saw: 'see', seen: 'see', got: 'get', gotten: 'get', gave: 'give', given: 'give', knew: 'know', known: 'know',
  thought: 'think', found: 'find', told: 'tell', felt: 'feel', left: 'leave', kept: 'keep', began: 'begin', begun: 'begin', brought: 'bring', bought: 'buy', built: 'build',
  held: 'hold', heard: 'hear', ran: 'run', wrote: 'write', written: 'write', spoke: 'speak', spoken: 'speak', stood: 'stand', understood: 'understand', paid: 'pay', met: 'meet',
  sat: 'sit', lost: 'lose', led: 'lead', fell: 'fall', fallen: 'fall', chose: 'choose', chosen: 'choose', grew: 'grow', grown: 'grow', drew: 'draw', drawn: 'draw', rose: 'rise', risen: 'rise',
  broke: 'break', broken: 'break', drove: 'drive', driven: 'drive', ate: 'eat', eaten: 'eat', flew: 'fly', flown: 'fly', wore: 'wear', worn: 'wear', won: 'win', sold: 'sell', sent: 'send',
  spent: 'spend', taught: 'teach', caught: 'catch', fought: 'fight', sought: 'seek', threw: 'throw', thrown: 'throw', hid: 'hide', hidden: 'hide', shook: 'shake', shaken: 'shake',
  children: 'child', men: 'man', women: 'woman', people: 'person', feet: 'foot', teeth: 'tooth', mice: 'mouse', better: 'good', best: 'good', worse: 'bad', worst: 'bad',
}


/** The spellings of one word to try in the dictionary, the word itself first, then its likely base forms
 *  (surprising -> surprise, stopped -> stop, studies -> study, quickly -> quick). */
export function baseForms(word: string): string[] {
  const w = word.toLowerCase().replace(/'s$/, '')
  const out = [w]
  if (IRREGULAR[w]) out.push(IRREGULAR[w])
  const add = (s: string) => s.length > 1 && !out.includes(s) && out.push(s)
  if (w.endsWith('ies')) add(w.slice(0, -3) + 'y')
  if (w.endsWith('ied')) add(w.slice(0, -3) + 'y')
  if (w.endsWith('es')) add(w.slice(0, -2))
  if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) add(w.slice(0, -1))
  for (const end of ['ing', 'ed']) {
    if (!w.endsWith(end) || w.length <= end.length + 2) continue
    const stem = w.slice(0, -end.length)
    if (!VOWEL.test(stem)) continue
    add(stem)
    add(stem + 'e')
    if (stem.length > 2 && stem[stem.length - 1] === stem[stem.length - 2]) add(stem.slice(0, -1)) // stopped -> stop
  }
  if (w.endsWith('ly') && w.length > 4) add(w.slice(0, -2))
  if (w.endsWith('er') && w.length > 4) add(w.slice(0, -2))
  if (w.endsWith('est') && w.length > 5) add(w.slice(0, -3))
  return out
}

/** The words of a phrase, for the buttons offered when the whole phrase is not in the dictionary. */
export const wordsOf = (text: string): string[] => [...new Set(text.toLowerCase().split(' ').filter((w) => w.length > 1))]

import test from 'node:test'
import assert from 'node:assert/strict'
import { groupByWord, nextIndex, normalizeQuery, senses, splitMatch } from './dictionary.ts'
import type { DictionaryWord } from '../types.ts'

test('normalizeQuery squeezes spaces and lower-cases', () => {
  assert.equal(normalizeQuery('  RU '), 'ru')
  assert.equal(normalizeQuery('Ice   Cr'), 'ice cr')
  assert.equal(normalizeQuery('   '), '')
})

test('splitMatch separates what was typed from the rest of the word', () => {
  assert.deepEqual(splitMatch('running', 'ru'), ['ru', 'nning'])
  assert.deepEqual(splitMatch('Running', ' RU '), ['Ru', 'nning']) // keeps the word's own spelling
  assert.deepEqual(splitMatch('run', 'run'), ['run', ''])
  assert.deepEqual(splitMatch('ice cream', 'ice c'), ['ice c', 'ream'])
})

test('splitMatch highlights nothing when the word does not start with the query', () => {
  assert.deepEqual(splitMatch('sprint', 'ru'), ['', 'sprint'])
  assert.deepEqual(splitMatch('run', ''), ['', 'run'])
  assert.deepEqual(splitMatch('run', 'runner'), ['', 'run'])
})

test('nextIndex wraps round the suggestions', () => {
  assert.equal(nextIndex(-1, 3, 'ArrowDown'), 0)
  assert.equal(nextIndex(0, 3, 'ArrowDown'), 1)
  assert.equal(nextIndex(2, 3, 'ArrowDown'), 0)
  assert.equal(nextIndex(-1, 3, 'ArrowUp'), 2)
  assert.equal(nextIndex(0, 3, 'ArrowUp'), 2)
  assert.equal(nextIndex(2, 3, 'ArrowUp'), 1)
  assert.equal(nextIndex(0, 0, 'ArrowDown'), -1)
})

const dw = (id: number, word: string, pos: string, over: Partial<DictionaryWord> = {}): DictionaryWord => ({ id, word, pos, level: 'A1', phonetic: null, definition: '', example: '', image: null, in_my_list: false, ...over })

test('entries of the same word are grouped, in the order the words first appear', () => {
  const g = groupByWord([dw(1, 'rule', 'noun'), dw(2, 'rule', 'verb'), dw(3, 'ruler', 'noun'), dw(4, 'rude', 'adjective')])
  assert.deepEqual(g.map((x) => [x.word, x.entries.map((e) => e.pos)]), [['rule', ['noun', 'verb']], ['ruler', ['noun']], ['rude', ['adjective']]])
  assert.deepEqual(groupByWord([]), [])
})

test('a group takes the first pronunciation and picture its entries have', () => {
  const g = groupByWord([dw(1, 'rule', 'noun'), dw(2, 'rule', 'verb', { phonetic: '/ruːl/', image: '/a.png' }), dw(3, 'rule', 'adjective', { phonetic: '/x/', image: '/b.png' })])
  assert.equal(g.length, 1)
  assert.equal(g[0].phonetic, '/ruːl/')
  assert.equal(g[0].image, '/a.png')
})

test('a Vietnamese meaning is split into its senses', () => {
  assert.deepEqual(senses('Nhận, lĩnh, thu; Tiếp, tiếp đón;  Chứa đựng'), ['Nhận, lĩnh, thu', 'Tiếp, tiếp đón', 'Chứa đựng'])
  assert.deepEqual(senses('Ngựa vằn'), ['Ngựa vằn'])
  assert.deepEqual(senses(null), [])
  assert.deepEqual(senses(' ; ;'), [])
})

test('a Vietnamese search is told by its letters, and what matched is cut out to highlight', async () => {
  const { isVietnamese, highlight } = await import('./dictionary.ts')
  assert.equal(isVietnamese('xe hơi'), true)
  assert.equal(isVietnamese('đi'), true)
  assert.equal(isVietnamese('car'), false)
  assert.equal(isVietnamese('xe hoi'), false)
  assert.equal(isVietnamese('123'), false)
  assert.deepEqual(highlight('Ô tô; xe hơi cũ', 'xe hơi'), [{ text: 'Ô tô; ', hit: false }, { text: 'xe hơi', hit: true }, { text: ' cũ', hit: false }])
  assert.deepEqual(highlight('quả táo', 'xe'), [{ text: 'quả táo', hit: false }])
  assert.deepEqual(highlight('xe xe', 'xe').map((x) => x.hit), [true, false, true])
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { MAX_ROWS, TEMPLATE_CSV, parseCsv, parseWordFile } from './wordImport.ts'

test('parseCsv handles quotes, escaped quotes, CRLF, a BOM and blank lines', () => {
  const text = '﻿word,meaning\r\n"ice cream","a cold, sweet food"\r\n\r\nsay,"he said ""hi"""\r\n'
  assert.deepEqual(parseCsv(text), [['word', 'meaning'], ['ice cream', 'a cold, sweet food'], ['say', 'he said "hi"']])
})

test('parseCsv works out the separator', () => {
  assert.deepEqual(parseCsv('a;b\n1;2'), [['a', 'b'], ['1', '2']])
  assert.deepEqual(parseCsv('a\tb\n1\t2'), [['a', 'b'], ['1', '2']])
  assert.deepEqual(parseCsv('a\n1'), [['a'], ['1']])
})

test('parseCsv keeps a quoted newline inside its field', () => {
  assert.deepEqual(parseCsv('a,b\n"x\ny",z'), [['a', 'b'], ['x\ny', 'z']])
})

test('a CSV becomes rows keyed by the columns the API expects', () => {
  const r = parseWordFile('w.csv', 'Term, Part of Speech ,CEFR,Meaning,Sentence,ignored\nBook,n,a1,a thing,I read a book.,x\n')
  assert.ok(r.ok)
  assert.deepEqual(r.missing, [])
  assert.deepEqual(r.rows, [{ word: 'Book', pos: 'n', level: 'a1', definition: 'a thing', example: 'I read a book.' }])
})

test('a picture column under its usual names', () => {
  const r = parseWordFile('w.csv', 'word,pos,level,Photo\nbook,noun,A1,https://example.com/b.jpg\n')
  assert.ok(r.ok)
  assert.deepEqual(r.rows, [{ word: 'book', pos: 'noun', level: 'A1', image: 'https://example.com/b.jpg' }])
})

test('missing required columns are named', () => {
  const r = parseWordFile('w.csv', 'word,definition\nbook,a thing')
  assert.ok(r.ok)
  assert.deepEqual(r.missing, ['pos', 'level'])
})

test('JSON: an array of objects, an object with words, and plain strings', () => {
  const a = parseWordFile('w.json', JSON.stringify([{ word: 'book', pos: 'noun', level: 'A1' }, { Word: 'run', type: 'verb', cefr: 'A1', meaning: 'move fast' }]))
  assert.ok(a.ok)
  assert.deepEqual(a.rows, [{ word: 'book', pos: 'noun', level: 'A1' }, { word: 'run', pos: 'verb', level: 'A1', definition: 'move fast' }])
  assert.deepEqual(a.missing, [])
  const b = parseWordFile('x.json', JSON.stringify({ words: [{ word: 'a', pos: 'noun', level: 'A1' }] }))
  assert.ok(b.ok && b.rows.length === 1)
  const c = parseWordFile('x.json', JSON.stringify(['apple', 'pear']))
  assert.ok(c.ok)
  assert.deepEqual(c.rows, [{ word: 'apple' }, { word: 'pear' }])
  assert.deepEqual(c.missing, ['pos', 'level'])
})

test('JSON is recognised by its content too', () => {
  const r = parseWordFile('words.txt', '[{"word":"a","pos":"noun","level":"A1"}]')
  assert.ok(r.ok && r.rows.length === 1)
})

test('files that cannot be used', () => {
  assert.deepEqual(parseWordFile('a.json', '{oops'), { ok: false, error: 'format' })
  assert.deepEqual(parseWordFile('a.json', '{"nothing":1}'), { ok: false, error: 'format' })
  assert.deepEqual(parseWordFile('a.json', '[]'), { ok: false, error: 'empty' })
  assert.deepEqual(parseWordFile('a.csv', ''), { ok: false, error: 'empty' })
  assert.deepEqual(parseWordFile('a.csv', 'word,pos,level\n'), { ok: false, error: 'empty' })
  const big = 'word,pos,level\n' + Array.from({ length: MAX_ROWS + 1 }, (_, i) => `w${i},noun,A1`).join('\n')
  assert.deepEqual(parseWordFile('a.csv', big), { ok: false, error: 'too_many', count: MAX_ROWS + 1 })
})

test('the template downloads as a valid file with three words', () => {
  const r = parseWordFile('template.csv', TEMPLATE_CSV)
  assert.ok(r.ok && r.rows.length === 3 && r.missing.length === 0)
  assert.equal(r.rows[1].definition, 'a cold, sweet food')
})

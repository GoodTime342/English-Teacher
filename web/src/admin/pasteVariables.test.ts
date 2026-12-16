import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatVariables, parseVariables } from './pasteVariables.ts'

test('one NAME=value per line, in order', () => {
  const r = parseVariables('OPENROUTER_API_KEY=abc123\nR2_BUCKET=photos\nMY_FLAG=on')
  assert.deepEqual(r.entries, [['OPENROUTER_API_KEY', 'abc123'], ['R2_BUCKET', 'photos'], ['MY_FLAG', 'on']])
  assert.deepEqual(r.problems, [])
})

test('blank lines, comments, export and Windows line ends are handled', () => {
  const r = parseVariables('# keys\r\n\r\nexport A_KEY=1\r\n   B_KEY = two  \r\n')
  assert.deepEqual(r.entries, [['A_KEY', '1'], ['B_KEY', 'two']])
  assert.deepEqual(r.problems, [])
})

test('names are capitalised and quotes around a value are removed', () => {
  const r = parseVariables('my_key="a value with spaces"\nother=\'single\'\nthird="not closed')
  assert.deepEqual(r.entries, [['MY_KEY', 'a value with spaces'], ['OTHER', 'single'], ['THIRD', '"not closed']])
})

test('the value is kept as typed: = and # inside it stay', () => {
  const r = parseVariables('URL_X=https://h.example/a?b=c#frag\nTOKEN=ab=cd==')
  assert.deepEqual(r.entries, [['URL_X', 'https://h.example/a?b=c#frag'], ['TOKEN', 'ab=cd==']])
})

test('the last one wins when a name repeats', () => {
  assert.deepEqual(parseVariables('A_B=1\nC_D=2\nA_B=3').entries, [['A_B', '3'], ['C_D', '2']])
})

test('a line that cannot be used is reported by number and reason, never by content', () => {
  const r = parseVariables('GOOD_ONE=1\nsk-live-0123456789abcdef\n1BAD=2\nBAD NAME=3\nEMPTY=\nX=1\nFINE_TWO=2')
  assert.deepEqual(r.problems, [
    { line: 2, reason: 'format' },
    { line: 3, reason: 'name' },
    { line: 4, reason: 'name' },
    { line: 5, reason: 'empty' },
    { line: 6, reason: 'name' }, // a name needs at least two characters
  ])
  assert.deepEqual(r.entries, [['GOOD_ONE', '1'], ['FINE_TWO', '2']])
  assert.ok(!JSON.stringify(r.problems).includes('sk-live'))
})

test('nothing pasted is nothing to add', () => {
  assert.deepEqual(parseVariables(''), { entries: [], problems: [] })
  assert.deepEqual(parseVariables('  \n# only a comment\n'), { entries: [], problems: [] })
})

test('formatVariables writes one NAME=value per line and parses back to the same entries', () => {
  const entries: [string, string][] = [['A_KEY', 'plain'], ['B_KEY', 'has # and = inside'], ['C_KEY', '"quoted"'], ['D_KEY', "'single'"], ['E_KEY', 'x=1']]
  const text = formatVariables(entries)
  assert.equal(text.split('\n')[0], 'A_KEY=plain')
  assert.deepEqual(parseVariables(text).entries, entries)
  assert.deepEqual(parseVariables(text).problems, [])
})

test('formatVariables of nothing is empty', () => {
  assert.equal(formatVariables([]), '')
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { pickedFor, pictureChoice, posLevelChoice, startDefinition, textFor, toChoice } from './addChoice.ts'

const word = { definition: 'To respect.', definition_vi: 'đánh giá cao; quý trọng; coi là, cho là', in_my_list: false, my_senses: undefined as number[] | null | undefined, my_definition: undefined as string | null | undefined }

test('a new word starts with all its meanings, or only the one whose + was pressed', () => {
  assert.deepEqual(pickedFor(word), [0, 1, 2])
  assert.deepEqual(pickedFor(word, 2), [2])
  assert.deepEqual(pickedFor(word, 9), [0, 1, 2]) // not a meaning of this word: all
})

test('a word already in the list starts with the meanings the learner kept', () => {
  assert.deepEqual(pickedFor({ ...word, in_my_list: true, my_senses: [1] }), [1])
  assert.deepEqual(pickedFor({ ...word, in_my_list: true, my_senses: null }), [0, 1, 2]) // null: all
  assert.deepEqual(pickedFor({ ...word, in_my_list: true, my_senses: [1] }, 2), [1, 2]) // + on another meaning adds it to those kept
  assert.deepEqual(pickedFor({ ...word, in_my_list: false, my_senses: [1] }, 2), [2]) // not in the list: the old choice means nothing
})

test('the meanings are written as one text, in order', () => {
  assert.equal(textFor(['a', 'b', 'c'], [2, 0]), 'a; c')
  assert.equal(textFor(['a', 'b'], []), '')
  assert.equal(textFor(['a', 'b'], [1, 1]), 'b')
})

test('what is saved: the kept meanings when not all, the texts trimmed', () => {
  assert.deepEqual(toChoice(['a', 'b', 'c'], [0, 2], ' a; c ', ' ex '), { senses: [0, 2], definition: 'a; c', example: 'ex' })
  assert.deepEqual(toChoice(['a', 'b', 'c'], [0, 1, 2], 'x', ''), { senses: null, definition: 'x', example: '' })
  assert.deepEqual(toChoice(['a'], [0], 'x', ''), { senses: null, definition: 'x', example: '' })
  assert.deepEqual(toChoice([], [], 'tự viết', ''), { senses: null, definition: 'tự viết', example: '' })
  assert.deepEqual(toChoice(['a', 'b', 'c'], [], 'x', '').senses, null) // none chosen: the server keeps them all
})

test('the definition box starts with the learner\'s wording, else the meanings, else the English meaning', () => {
  assert.equal(startDefinition({ ...word, my_definition: 'của tôi' }), 'của tôi')
  assert.equal(startDefinition({ ...word, my_definition: 'của tôi' }, 1), 'quý trọng') // a meaning was picked: start from it
  assert.equal(startDefinition(word), 'đánh giá cao; quý trọng; coi là, cho là')
  assert.equal(startDefinition({ ...word, in_my_list: true, my_senses: [2] }), 'coi là, cho là')
  assert.equal(startDefinition({ definition: 'To respect.', definition_vi: null, in_my_list: false, my_definition: null, my_senses: null }), 'To respect.')
})

test('the picture part of what is sent follows what the learner did', () => {
  assert.deepEqual(pictureChoice(null, false), {})
  assert.deepEqual(pictureChoice(null, true), { remove_image: true }) // they took their picture away
  assert.deepEqual(pictureChoice({ kind: 'web', url: 'https://a/1.jpg', thumb: 't', credit: 'by x' }, false), { image_url: 'https://a/1.jpg', image_credit: 'by x' })
  assert.deepEqual(pictureChoice({ kind: 'upload', file: 'words/me/k.webp', preview: 'blob:x' }, true), { image_key: 'words/me/k.webp' })
  assert.deepEqual(pictureChoice({ kind: 'keep', preview: 'u' }, true), {})
})

test('only a part of speech or level the learner changed is sent', () => {
  assert.deepEqual(posLevelChoice({ pos: 'noun', level: '' }, 'noun', ''), {})
  assert.deepEqual(posLevelChoice({ pos: 'noun', level: '' }, 'verb', 'B2'), { pos: 'verb', level: 'B2' })
  assert.deepEqual(posLevelChoice({ pos: 'noun', level: 'B1' }, 'noun', 'B1'), {})
  assert.deepEqual(posLevelChoice({ pos: 'noun', level: 'B1' }, '', ''), {})
})

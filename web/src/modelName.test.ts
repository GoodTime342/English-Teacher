import test from 'node:test'
import assert from 'node:assert/strict'
import { modelName } from './modelName.ts'

test('a Gemini model id is shown as a readable name', () => {
  assert.equal(modelName('gemini-3.8-flash'), 'Gemini 3.8 Flash')
  assert.equal(modelName('gemini-3.1-flash-lite'), 'Gemini 3.1 Flash-Lite')
  assert.equal(modelName('gemini-3.5-flash'), 'Gemini 3.5 Flash')
  assert.equal(modelName('gemini-3.1-flash-lite-preview'), 'Gemini 3.1 Flash-Lite (preview)')
  assert.equal(modelName('gemini-3-flash'), 'Gemini 3 Flash')
})

test('anything else is shown as it is, and nothing is nothing', () => {
  assert.equal(modelName('some-other-model'), 'some-other-model')
  assert.equal(modelName(' x '), 'x')
  assert.equal(modelName(null), '')
  assert.equal(modelName(undefined), '')
})

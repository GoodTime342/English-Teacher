import test from 'node:test'
import assert from 'node:assert/strict'
import { modelName } from './modelName.ts'

test('a Gemini model id is shown as a short name', () => {
  assert.equal(modelName('gemini-3.8-flash'), '3.8 Flash')
  assert.equal(modelName('gemini-3.1-flash-lite'), '3.1 Flash-Lite')
  assert.equal(modelName('gemini-3.5-flash'), '3.5 Flash')
  assert.equal(modelName('gemini-3.1-flash-lite-preview'), '3.1 Flash-Lite (preview)')
  assert.equal(modelName('gemini-3-flash'), '3 Flash')
  assert.equal(modelName('google/gemini-3.8-flash'), '3.8 Flash') // OpenRouter's id
})

test('a Claude model id is shown as its name', () => {
  assert.equal(modelName('anthropic/claude-haiku-5.5'), 'Claude Haiku 5.5')
})

test('anything else is shown as it is, and nothing is nothing', () => {
  assert.equal(modelName('some-other-model'), 'some-other-model')
  assert.equal(modelName(' x '), 'x')
  assert.equal(modelName(null), '')
  assert.equal(modelName(undefined), '')
})

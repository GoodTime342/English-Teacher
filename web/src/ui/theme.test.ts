import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { THEME_COLOR, parsePref, resolveTheme } from './theme.ts'

test('parsePref keeps known choices and falls back to system', () => {
  assert.equal(parsePref('light'), 'light')
  assert.equal(parsePref('dark'), 'dark')
  assert.equal(parsePref('stratosphere'), 'stratosphere')
  assert.equal(parsePref('system'), 'system')
  for (const bad of [null, undefined, '', 'Dark', 'blue']) assert.equal(parsePref(bad), 'system')
})

test('resolveTheme follows the device only for system', () => {
  assert.equal(resolveTheme('system', true), 'dark')
  assert.equal(resolveTheme('system', false), 'light')
  assert.equal(resolveTheme('light', true), 'light')
  assert.equal(resolveTheme('dark', false), 'dark')
  assert.equal(resolveTheme('stratosphere', true), 'stratosphere')
})

test('the browser chrome colours match the CSS backgrounds', () => {
  const light = /--color-bg:\s*(#[0-9a-f]{6})/i.exec(readFileSync(new URL('../organic.css', import.meta.url), 'utf8'))![1]
  const dark = /--color-bg:\s*(#[0-9a-f]{6})/i.exec(readFileSync(new URL('../theme-dark.css', import.meta.url), 'utf8'))![1]
  const stratosphere = /--color-bg:\s*(#[0-9a-f]{6})/i.exec(readFileSync(new URL('../theme-stratosphere.css', import.meta.url), 'utf8'))![1]
  assert.equal(THEME_COLOR.light, light.toLowerCase())
  assert.equal(THEME_COLOR.dark, dark.toLowerCase())
  assert.equal(THEME_COLOR.stratosphere, stratosphere.toLowerCase())
  assert.match(readFileSync(new URL('../../index.html', import.meta.url), 'utf8'), new RegExp(`'${dark}'`))
  assert.match(readFileSync(new URL('../../index.html', import.meta.url), 'utf8'), new RegExp(`'${stratosphere}'`))
})

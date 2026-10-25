/// <reference types="node" />
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { VERSION } from './version.ts'

test('the version is 0.<pull request number>, written without a leading v or a patch number', () => {
  assert.match(VERSION, /^0\.[1-9]\d*$/)
})

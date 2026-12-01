import assert from 'node:assert/strict'
import { test } from 'node:test'
import { filterTeachers, firstPick, initialOf } from './teachers.ts'
import type { Teacher } from '../types.ts'

const t = (id: string, gender: 'female' | 'male', age_band: string): Teacher => ({ id, name: id === 'duc' ? 'Đức' : id[0].toUpperCase() + id.slice(1), gender, age_band, description: '', avatar: null })
const LIST = [t('lan', 'female', 'adult'), t('hung', 'male', 'senior'), t('hoa', 'female', 'senior'), t('minh', 'male', 'adult')]
const ids = (list: Teacher[]) => list.map((x) => x.id)

test('filters by the teacher gender and age, together', () => {
  assert.deepEqual(ids(filterTeachers(LIST, 'all', 'all')), ['lan', 'hung', 'hoa', 'minh'])
  assert.deepEqual(ids(filterTeachers(LIST, 'female', 'all')), ['lan', 'hoa'])
  assert.deepEqual(ids(filterTeachers(LIST, 'all', 'older')), ['hung', 'hoa'])
  assert.deepEqual(ids(filterTeachers(LIST, 'male', 'younger')), ['minh'])
})

test('the teacher picked last time is chosen first, if still offered', () => {
  assert.equal(firstPick(LIST, 'hoa'), 'hoa')
  assert.equal(firstPick(LIST, 'gone'), 'lan')
  assert.equal(firstPick(LIST, null), 'lan')
  assert.equal(firstPick([], 'lan'), null)
})

test('the initial keeps Vietnamese letters', () => {
  assert.equal(initialOf(t('duc', 'male', 'senior')), 'Đ')
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { createAccountStorage, initialWorkspaceRoute } from './accountStorage.js'
import { AVAILABILITY_STORAGE_KEY, readAvailability, writeAvailability } from './availability.js'
import { emptySyllabusState, readSyllabusState, writeSyllabusState } from './syllabus.js'

test('switching accounts separates preview data, restores the original account and ignores anonymous data', () => {
  const saved = new Map()
  const storage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) }
  const first = createAccountStorage(17, () => storage)
  const second = createAccountStorage(18, () => storage)
  writeAvailability({ blocks: [], completed: true, timeZone: 'UTC' }, storage)
  assert.equal(readAvailability(first, 'UTC').completed, false)
  writeAvailability({ blocks: [], completed: true, timeZone: 'UTC' }, first)
  writeSyllabusState(emptySyllabusState('UTC'), first)
  assert.equal(readAvailability(second, 'UTC').completed, false)
  assert.equal(readSyllabusState(second, 'UTC').courses.length, 0)
  assert.equal(readAvailability(createAccountStorage(17, () => storage), 'UTC').completed, true)
  assert.equal(saved.has(AVAILABILITY_STORAGE_KEY), true)
  second.setItem('draft', 'second account')
  first.setItem('draft', 'first account')
  assert.equal(first.getItem('draft'), 'first account')
  assert.equal(second.getItem('draft'), 'second account')
})

test('blocked browser storage remains a visible error instead of silently pretending to save', () => {
  const blocked = createAccountStorage(17, () => { throw new Error('Storage blocked') })
  assert.match(readAvailability(blocked).error, /could not be loaded/)
  assert.match(readSyllabusState(blocked).error, /could not be loaded/)
  assert.throws(() => writeAvailability({ blocks: [], completed: true, timeZone: 'UTC' }, blocked), /Storage blocked/)
  assert.throws(() => createAccountStorage(null), /account ID/)
})

test('new accounts start at availability while returning users resume only their own preview or deep link', () => {
  const empty = { draft: null, courses: [] }
  assert.equal(initialWorkspaceRoute('login', { completed: false }, empty), 'onboarding-study-availability')
  assert.equal(initialWorkspaceRoute('login', { completed: true }, empty), 'syllabus-upload')
  assert.equal(initialWorkspaceRoute('login', { completed: true }, { ...empty, draft: {} }), 'syllabus-review')
  assert.equal(initialWorkspaceRoute('', { completed: true }, { ...empty, courses: [{}] }), 'calendar-dashboard')
  assert.equal(initialWorkspaceRoute('settings', { completed: false }, empty), 'settings')
  assert.equal(initialWorkspaceRoute('not-a-route', { completed: false }, empty), 'onboarding-study-availability')
})

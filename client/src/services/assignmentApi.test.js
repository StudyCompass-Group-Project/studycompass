import test from 'node:test'
import assert from 'node:assert/strict'
import { createAssignmentApi } from './assignmentApi.js'
import { assignmentValues, assignmentSnapshot } from '../utils/assignments.js'

const user = { id: 17, timezone: 'America/Los_Angeles' }
const original = { id: 9, course_id: 3, title: 'Final', description: null, due_date: '2026-12-15T01:00:00.000Z', completed: false, estimated_hours: 2 }
const json = (data, status = 200) => new Response(JSON.stringify(data), { status })
const fresh = () => ({ ...assignmentValues(null, user.timezone, 3), title: 'New', dueDate: '2026-12-14', dueTime: '17:00', estimatedHours: '2' })
function mock(responses) {
  const calls = []
  const api = createAssignmentApi(async (path, options) => {
    calls.push({ path, ...options, body: options.body && JSON.parse(options.body) })
    assert.ok(responses.length, 'Unexpected request ' + path)
    const next = responses.shift(); if (next instanceof Error) throw next; return next
  })
  return { api, calls }
}

test('add uses the existing POST route with account verification, cookies, and the selected course', async () => {
  const { api, calls } = mock([json(user), json({ ...original, title: 'New' }, 201)])
  const result = await api.save(17, user.timezone, fresh(), null)
  assert.equal(result.assignment.id, 9); assert.deepEqual(result.removed, [])
  assert.deepEqual(calls.map(c => [c.path, c.method]), [['/api/settings', 'GET'], ['/api/assignments', 'POST']])
  assert.deepEqual(calls[1].body, { course_id: 3, title: 'New', description: null, estimated_hours: 2, due_date: original.due_date, timezone: user.timezone })
  assert.ok(calls.every(c => c.credentials === 'include'))
})

test('edit patches only changed fields, preserves unknown due-time meaning, and sends the original snapshot', async () => {
  const { api, calls } = mock([json(user), json({ ...original, title: 'Edited', removed_session_ids: [] })])
  await api.save(17, user.timezone, { ...assignmentValues(original, user.timezone), title: 'Edited' }, original)
  assert.deepEqual(calls[1].body, { title: 'Edited', expected: assignmentSnapshot(original), timezone: user.timezone, remove_future_sessions: false })
  assert.equal(calls[1].path, '/api/assignments/9'); assert.equal(calls[1].method, 'PATCH')
})

test('completion and reopening are explicit and session cleanup is opt-in', async () => {
  const { api, calls } = mock([json(user), json({ ...original, completed: true, removed_session_ids: [12] }), json(user), json({ ...original, removed_session_ids: [] })])
  assert.deepEqual((await api.complete(17, user.timezone, original, true, true)).removed, [12])
  await api.complete(17, user.timezone, { ...original, completed: true }, false)
  assert.equal(calls[1].body.completed, true); assert.equal(calls[1].body.remove_future_sessions, true)
  assert.equal(calls[3].body.completed, false); assert.equal(calls[3].body.remove_future_sessions, false)
})

test('delete requires confirmation before any request and returns exactly the cleanup IDs', async () => {
  const { api, calls } = mock([json(user), json({ message: 'Assignment deleted', removed_session_ids: [12] })])
  await assert.rejects(api.remove(17, user.timezone, original, false, true), { status: 400 })
  assert.equal(calls.length, 0)
  assert.deepEqual(await api.remove(17, user.timezone, original, true, true), { removed: [12] })
  assert.equal(calls[1].method, 'DELETE')
  assert.deepEqual(calls[1].body, { confirmed: true, expected: assignmentSnapshot(original), timezone: user.timezone, remove_future_sessions: true })
})

test('invalid input and changed accounts or zones prevent assignment writes', async () => {
  const invalid = mock([])
  await assert.rejects(invalid.api.save(17, user.timezone, { ...fresh(), dueDate: '2026-02-30' }, null), { status: 400 })
  await assert.rejects(invalid.api.save(17, user.timezone, assignmentValues(original, user.timezone), original), { status: 400 })
  assert.equal(invalid.calls.length, 0)
  for (const profile of [{ ...user, id: 18 }, { ...user, timezone: 'UTC' }]) {
    const { api, calls } = mock([json(profile)])
    await assert.rejects(api.remove(17, user.timezone, original, true))
    assert.equal(calls.length, 1)
  }
})

test('a stale editor or lost write is reported without automatically retrying or issuing another mutation', async () => {
  for (const response of [json({ error: 'Assignment changed in another tab' }, 409), new TypeError('Disconnected'), json({ wrong: 'result' })]) {
    const { api, calls } = mock([json(user), response])
    await assert.rejects(api.save(17, user.timezone, fresh(), null))
    assert.equal(calls.filter(c => c.method === 'POST').length, 1)
  }
})

test('cleanup results must be confirmed, including when no assignment fields changed', async () => {
  const { api, calls } = mock([json(user), json({ ...original, removed_session_ids: [12] })])
  await api.save(17, user.timezone, assignmentValues(original, user.timezone), original, true)
  assert.equal(calls[1].body.remove_future_sessions, true)
  const broken = mock([json(user), json(original)])
  await assert.rejects(broken.api.complete(17, user.timezone, original, true, true), /session changes could not be confirmed/)
})

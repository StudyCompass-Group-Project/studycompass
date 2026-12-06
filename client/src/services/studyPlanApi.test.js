import test from 'node:test'
import assert from 'node:assert/strict'
import { createStudyPlanApi } from './studyPlanApi.js'
import { defaultPlanOptions } from '../utils/studyPlan.js'

const user = { id: 17, timezone: 'America/Los_Angeles' }
const preview = { dry_run: true, timezone: user.timezone, range_start: '2026-12-07T16:00:00Z', range_end: '2026-12-10T16:00:00Z', expires_at: '2026-12-07T16:15:00Z', warnings: [],
  preview_token: 'server-signed-preview', sessions: [{ course_id: 3, assignment_id: 9, title: 'Study', start_time: '2026-12-07T20:00:00Z', end_time: '2026-12-07T21:00:00Z' }],
  coverage: [{ assignment_id: 9, title: 'Final', needed_minutes: 60, scheduled_minutes: 60, remaining_minutes: 0 }], replacements: [] }
const json = (value, status = 200) => new Response(JSON.stringify(value), { status })
function mock(responses) {
  const calls = []
  const api = createStudyPlanApi(async (path, options) => {
    calls.push({ path, ...options, body: options.body && JSON.parse(options.body) })
    assert.ok(responses.length, 'Unexpected request ' + path)
    const next = responses.shift(); if (next instanceof Error) throw next; return next
  })
  return { api, calls }
}

test('planning requests preview-only generation, with cookies and explicit account-zone settings', async () => {
  const { api, calls } = mock([json(user), json(preview)])
  assert.deepEqual(await api.preview(17, user.timezone, defaultPlanOptions), preview)
  assert.deepEqual(calls.map(c => c.path), ['/api/settings', '/api/study-plan/generate'])
  assert.deepEqual(calls[1].body, { ...defaultPlanOptions, dry_run: true, timezone: user.timezone })
  assert.ok(calls.every(c => c.credentials === 'include'))
})

test('saving confirms the exact server preview without a second generation request', async () => {
  const saved = { sessions: [{ ...preview.sessions[0], id: 42 }], replaced_previous: 0 }
  const { api, calls } = mock([json(user), json(saved, 201)])
  assert.deepEqual(await api.apply(17, user.timezone, preview, true), saved)
  assert.equal(calls[1].path, '/api/study-plan/apply')
  assert.deepEqual(calls[1].body, { confirmed: true, preview_token: preview.preview_token })
  await assert.rejects(api.apply(17, user.timezone, preview, false), { status: 400 })
  assert.equal(calls.length, 2)
})

test('estimate and completion changes use existing routes and only the intended fields', async () => {
  const { api, calls } = mock([json(user), json({ id: 9 }), json(user), json({ id: 42 })])
  assert.equal(await api.saveEstimate(17, user.timezone, 9, '1.5'), 1.5)
  await api.completeSession(17, user.timezone, 42, true)
  assert.deepEqual(calls.filter(c => c.method === 'PATCH').map(c => [c.path, c.body]), [
    ['/api/assignments/9', { estimated_hours: 1.5 }], ['/api/study-sessions/42', { completed: true }],
  ])
})

test('changed accounts, time zones, invalid options and malformed previews never trigger a save', async () => {
  for (const profile of [{ ...user, id: 18 }, { ...user, timezone: 'UTC' }]) {
    const { api, calls } = mock([json(profile)])
    await assert.rejects(api.preview(17, user.timezone, defaultPlanOptions))
    assert.equal(calls.length, 1)
  }
  const { api, calls } = mock([json(user), json({ ...preview, sessions: [{ ...preview.sessions[0], end_time: 'bad' }] })])
  await assert.rejects(api.preview(17, user.timezone, { ...defaultPlanOptions, days: 40 }), { status: 400 })
  assert.equal(calls.length, 0)
  await assert.rejects(api.preview(17, user.timezone, defaultPlanOptions), /invalid preview/)
  assert.equal(calls.filter(c => c.method === 'POST').length, 1)
})

test('AI/quota errors remain useful and interrupted saves are not automatically retried', async () => {
  const { api, calls } = mock([json(user), json({ error: 'AI service busy' }, 503)])
  await assert.rejects(api.preview(17, user.timezone, defaultPlanOptions), /AI service busy/)
  assert.equal(calls.length, 2)
  for (const failure of [new TypeError('Disconnected'), json({ error: 'Schedule changed' }, 409)]) {
    const attempt = mock([json(user), failure])
    await assert.rejects(attempt.api.apply(17, user.timezone, preview, true))
    assert.equal(attempt.calls.length, 2)
  }
})

test('preview cancellation aborts the read-only request without applying sessions', async () => {
  const controller = new AbortController(), calls = []
  const api = createStudyPlanApi(async (path, options) => {
    calls.push(path)
    if (path === '/api/settings') return json(user)
    return new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')), { once: true })
      controller.abort()
    })
  })
  await assert.rejects(api.preview(17, user.timezone, defaultPlanOptions, controller.signal), { name: 'AbortError' })
  assert.deepEqual(calls, ['/api/settings', '/api/study-plan/generate'])
})

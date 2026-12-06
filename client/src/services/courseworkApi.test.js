import assert from 'node:assert/strict'
import test from 'node:test'
import { createCourseworkApi } from './courseworkApi.js'
import { createManualReview } from './syllabusExtraction.js'
import { manualReviewPayload } from '../utils/syllabus.js'

const profile = { id: 17, timezone: 'America/Los_Angeles' }
const draft = { ...createManualReview({ name: 'syllabus.pdf', type: 'application/pdf', size: 20, lastModified: 5 }, 'same-draft'),
  course: { name: 'Testing', code: '', instructor: '', term: '', topics: '', notes: '' } }
const json = (value, status = 200) => new Response(JSON.stringify(value), { status })
function mock(responses) {
  const calls = []
  const api = createCourseworkApi(async (path, options) => {
    calls.push({ path, ...options, body: options.body && JSON.parse(options.body) })
    assert.ok(responses.length, 'Unexpected request ' + path)
    const response = responses.shift()
    if (response instanceof Error) throw response
    return response
  })
  return { api, calls }
}

test('coursework loads owned courses, assignments and review metadata through existing routes', async () => {
  const { api, calls } = mock([json(profile), json([]), json([]), json([]), json([])])
  const data = await api.load(17, profile.timezone)
  assert.deepEqual(data.events, [])
  assert.deepEqual(calls.map(call => call.path), ['/api/settings', '/api/courses', '/api/assignments', '/api/syllabi?include_parsed=true', '/api/study-sessions'])
  assert.ok(calls.every(call => call.credentials === 'include' && call.method === 'GET'))
})

test('explicit approval prepares a manual review then uses the existing apply route, never the AI upload', async () => {
  const { api, calls } = mock([json(profile), json({ id: 42, status: 'pending' }, 201), json({ course_id: 3 })])
  assert.deepEqual(await api.approve(17, draft, profile.timezone, true), { syllabusId: 42, alreadyApplied: false })
  const writes = calls.filter(call => call.method === 'POST')
  assert.deepEqual(writes.map(call => call.path), ['/api/syllabi/manual', '/api/syllabi/42/apply'])
  assert.deepEqual(writes[0].body, { confirmed: true, timezone: profile.timezone, review: manualReviewPayload(draft) })
  assert.deepEqual(writes[1].body, writes[0].body)
  assert.equal('user_id' in writes[0].body, false)
})

test('lost apply responses recover without creating another course, regardless of JSONB key ordering', async () => {
  const reverseKeys = value => Array.isArray(value) ? value.map(reverseKeys) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, reverseKeys(item)])) : value
  const { api, calls } = mock([json(profile), json({ id: 42, status: 'applied', parsed: { review: reverseKeys(manualReviewPayload(draft)) } })])
  assert.deepEqual(await api.approve(17, draft, profile.timezone, true), { syllabusId: 42, alreadyApplied: true })
  assert.equal(calls.length, 2)
})

test('a conflicting previously approved revision requires reloading the saved version', async () => {
  const saved = manualReviewPayload(draft); saved.course.name = 'Other edits'
  const { api, calls } = mock([json(profile), json({ id: 42, status: 'applied', parsed: { review: saved } })])
  await assert.rejects(api.approve(17, draft, profile.timezone, true), { status: 409 })
  assert.equal(calls.length, 2)
})

test('missing confirmation and invalid data cannot write; changed account or time zone blocks approval', async () => {
  const { api, calls } = mock([])
  await assert.rejects(api.approve(17, draft, profile.timezone, false), { status: 400 })
  await assert.rejects(api.approve(17, { ...draft, course: { ...draft.course, name: '' } }, profile.timezone, true), { status: 400 })
  assert.equal(calls.length, 0)
  for (const data of [{ ...profile, id: 18 }, { ...profile, timezone: 'UTC' }]) {
    const { api, calls } = mock([json(data)])
    await assert.rejects(api.approve(17, draft, profile.timezone, true), error => [401, 409].includes(error.status))
    assert.equal(calls.length, 1)
  }
})

test('partial approval failures are surfaced without automatic POST retries', async () => {
  for (const failure of [json({ error: 'Failed' }, 503), new TypeError('Disconnected'), json({ error: 'No token' }, 401)]) {
    const { api, calls } = mock([json(profile), json({ id: 42, status: 'pending' }), failure])
    await assert.rejects(api.approve(17, draft, profile.timezone, true))
    assert.equal(calls.length, 3)
  }
})

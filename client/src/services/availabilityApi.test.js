import assert from 'node:assert/strict'
import test from 'node:test'
import { createAvailabilityApi } from './availabilityApi.js'
import { availabilityToApi } from '../utils/availabilityApi.js'

const user = { id: 17, timezone: 'America/Los_Angeles' }
const block = { id: '42', title: 'Job', category: 'Work / Job', recurring: true, days: [0, 2], start: '17:00', end: '21:00', date: '', startDate: '2026-11-30' }
const row = { id: 42, ...availabilityToApi(block, user.timezone) }
const json = (data, status = 200) => new Response(JSON.stringify(data), { status })
function mock(responses) {
  const calls = []
  const api = createAvailabilityApi(async (path, options) => {
    calls.push({ path, ...options, body: options.body && JSON.parse(options.body) })
    assert.ok(responses.length, `Unexpected request ${path}`)
    const response = responses.shift()
    if (response instanceof Error) throw response
    return response
  })
  return { api, calls }
}

test('availability loads only from the authenticated account and reads the saved time zone', async () => {
  const { api, calls } = mock([json(user), json([row])])
  const data = await api.load(17)
  assert.deepEqual(data, { blocks: [{ ...block, bufferBefore: 0, bufferAfter: 0 }], timeZone: user.timezone })
  assert.deepEqual(calls.map(call => call.path), ['/api/settings', '/api/availability'])
  assert.ok(calls.every(call => call.credentials === 'include' && call.method === 'GET'))
})

test('POST and PATCH send one block, preserve the server ID, and never bulk replace the schedule', async () => {
  const { api, calls } = mock([json(user), json(row, 201), json(user), json({ ...row, name: 'Updated' })])
  const saved = await api.save(17, { ...block, id: 'temporary-id' }, user.timezone)
  assert.equal(saved.id, '42')
  const updated = await api.save(17, { ...block, title: 'Updated' }, user.timezone, '42')
  assert.equal(updated.title, 'Updated')
  const writes = calls.filter(call => call.method !== 'GET')
  assert.deepEqual(writes.map(({ path, method }) => [path, method]), [['/api/availability', 'POST'], ['/api/availability/42', 'PATCH']])
  assert.deepEqual(writes[0].body, availabilityToApi(block, user.timezone))
  assert.equal('user_id' in writes[0].body, false)
})

test('DELETE targets the selected saved block after checking the account and time zone', async () => {
  const { api, calls } = mock([json(user), json({ message: 'Availability block deleted' })])
  await api.remove(17, '42', user.timezone)
  assert.deepEqual(calls.map(({ path, method }) => [path, method]), [['/api/settings', 'GET'], ['/api/availability/42', 'DELETE']])
})

test('time-zone setup sends only timezone and will not reinterpret existing saved blocks', async () => {
  const { api, calls } = mock([json({ ...user, timezone: 'UTC' }), json([]), json(user), json(user), json([row])])
  assert.equal(await api.setTimeZone(17, user.timezone), user.timezone)
  assert.deepEqual(calls[2].body, { timezone: user.timezone })
  await assert.rejects(api.setTimeZone(17, 'UTC'), { status: 409 })
  assert.equal(calls.filter(call => call.method === 'PATCH').length, 1)
})

test('an expired session or changed account/time zone prevents writes', async () => {
  for (const profile of [json({ error: 'No token found' }, 401), json({ ...user, id: 18 }), json({ ...user, timezone: 'UTC' })]) {
    const { api, calls } = mock([profile])
    await assert.rejects(api.save(17, block, user.timezone), error => [401, 409].includes(error.status))
    assert.equal(calls.length, 1)
  }
})

test('failed or lost writes are surfaced without automatically repeating POST', async () => {
  for (const response of [json({ error: 'Failed' }, 503), new TypeError('Disconnected'), json({ wrong: 'record' })]) {
    const { api, calls } = mock([json(user), response])
    await assert.rejects(api.save(17, block, user.timezone))
    assert.equal(calls.filter(call => call.method === 'POST').length, 1)
  }
})

test('invalid drafts and malformed saved data never masquerade as a saved or empty schedule', async () => {
  const { api, calls } = mock([json(user), json({ rows: [] })])
  await assert.rejects(api.save(17, { ...block, start: 'bad' }, user.timezone), { status: 400 })
  assert.equal(calls.length, 0)
  await assert.rejects(api.load(17), /invalid availability/)
})

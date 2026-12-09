import assert from 'node:assert/strict'
import test from 'node:test'
import { createSettingsApi } from './settingsApi.js'

const user = { id: 17, username: 'release_test', email: 'release@example.com' }
const json = (value, status = 200) => new Response(JSON.stringify(value), { status })
function mockApi(responses) {
  const calls = []
  const api = createSettingsApi(async (path, options) => {
    calls.push({ path, ...options, body: options.body && JSON.parse(options.body) })
    assert.ok(responses.length, `Unexpected request: ${path}`)
    return responses.shift()
  })
  return { api, calls }
}

test('profile editing uses the existing cookie-backed route and sends only changed account fields', async () => {
  const saved = { ...user, email: 'updated@example.com' }
  const { api, calls } = mockApi([json(user), json({ ...saved, timezone: 'America/Los_Angeles', theme_mode: 'dark' })])
  assert.deepEqual(await api.saveProfile(user.id, { ...user, email: ' Updated@Example.com ', timezone: 'UTC', password: 'ignored' }, user), saved)
  assert.deepEqual(calls.map(call => [call.path, call.method]), [['/api/settings', 'GET'], ['/api/settings/profile', 'PATCH']])
  assert.deepEqual(calls[1].body, { email: saved.email })
  assert.ok(calls.every(call => call.credentials === 'include' && call.cache === 'no-store'))
})

test('invalid or unchanged profile input never writes or loads the account', async () => {
  const { api, calls } = mockApi([])
  for (const values of [{ ...user, username: 'ab' }, { ...user, username: 'bad name' }, { ...user, email: 'broken' }, { ...user, email: 'a'.repeat(256) + '@example.com' }, user]) {
    await assert.rejects(api.saveProfile(user.id, values, user), { status: 400 })
  }
  assert.equal(calls.length, 0)
})

test('a switched account or expired session stops the profile write', async () => {
  for (const response of [json({ ...user, id: 99 }), json({ error: 'Session expired' }, 401)]) {
    const { api, calls } = mockApi([response])
    await assert.rejects(api.saveProfile(user.id, { ...user, username: 'updated_name' }, user), { status: 401 })
    assert.equal(calls.length, 1)
  }
})

test('a newer edit to the same field requires reload; edits to a different field are preserved', async () => {
  const latest = { ...user, username: 'newer_name' }
  const stale = mockApi([json(latest)])
  await assert.rejects(stale.api.saveProfile(user.id, { ...user, username: 'my_edit' }, user), { status: 409, needsReload: true })
  assert.equal(stale.calls.length, 1)
  const saved = { ...latest, email: 'updated@example.com' }
  const safe = mockApi([json(latest), json(saved)])
  assert.deepEqual(await safe.api.saveProfile(user.id, { ...user, email: saved.email }, user), saved)
  assert.deepEqual(safe.calls[1].body, { email: saved.email })
})

test('duplicate account errors stay actionable and backend failures do not report success or leak details', async () => {
  for (const [status, message] of [[409, 'That username is already taken'], [500, 'internal database detail']]) {
    const { api } = mockApi([json(user), json({ error: message }, status)])
    await assert.rejects(api.saveProfile(user.id, { ...user, username: 'updated_name' }, user), error => {
      assert.equal(error.status, status)
      if (status === 409) assert.equal(error.message, message)
      else assert.ok(!error.message.includes('database detail'))
      return true
    })
  }
})

test('an incorrect saved response is never accepted as a successful profile change', async () => {
  for (const saved of [user, { ...user, username: null }, { ...user, id: 99, username: 'updated_name' }]) {
    const { api } = mockApi([json(user), json(saved)])
    await assert.rejects(api.saveProfile(user.id, { ...user, username: 'updated_name' }, user))
  }
})

test('refresh reads the saved account without returning unrelated preferences', async () => {
  const { api } = mockApi([json({ ...user, timezone: 'America/Los_Angeles', theme_mode: 'dark' })])
  assert.deepEqual(await api.loadProfile(user.id), user)
})

test('network errors and cancelled profile reads remain failures', async () => {
  const api = createSettingsApi(async () => { throw new TypeError('Failed to fetch') })
  await assert.rejects(api.loadProfile(user.id), /Could not reach the server/)
  const controller = new AbortController()
  controller.abort()
  const cancelled = createSettingsApi(async (_path, { signal }) => { throw signal.reason })
  await assert.rejects(cancelled.loadProfile(user.id, { signal: controller.signal }), { name: 'AbortError' })
})

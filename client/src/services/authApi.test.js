import assert from 'node:assert/strict'
import test from 'node:test'
import { AccountCreatedError, ApiError, createAuthApi } from './authApi.js'

const user = { id: 17, username: 'release_test', email: 'release@example.com' }
const json = (data, status = 200) => new Response(JSON.stringify(data), { status })

function mockApi(responses) {
  const calls = []
  const api = createAuthApi(async (path, options) => {
    calls.push({ path, ...options, body: options.body && JSON.parse(options.body) })
    assert.ok(responses.length, `Unexpected request: ${path}`)
    return responses.shift()
  })
  return { api, calls }
}

test('sign-in uses the existing contract, preserves the password and verifies the cookie with /me', async () => {
  const { api, calls } = mockApi([json({ message: 'Logged in', user }), json({ user })])
  assert.deepEqual(await api.signIn({ identifier: ' release_test ', password: ' pass 1! ' }), user)
  assert.deepEqual(calls.map(({ path, method }) => [path, method]), [
    ['/api/auth/login', 'POST'], ['/api/auth/me', 'GET'],
  ])
  assert.deepEqual(calls[0].body, { identifier: 'release_test', password: ' pass 1! ' })
  for (const call of calls) {
    assert.equal(call.credentials, 'include')
    assert.equal(call.cache, 'no-store')
    assert.equal(call.headers.Accept, 'application/json')
  }
  assert.equal(calls[0].headers['Content-Type'], 'application/json')
})

test('registration logs in separately and sends only fields the backend accepts', async () => {
  const { api, calls } = mockApi([json({ user }, 201), json({ user }), json({ user })])
  assert.deepEqual(await api.registerAndSignIn({
    email: ' release@example.com ', username: ' release_test ', password: ' Example1! ',
    confirmPassword: ' Example1! ', permission: true,
  }), user)
  assert.deepEqual(calls.map(call => call.path), ['/api/auth/register', '/api/auth/login', '/api/auth/me'])
  assert.deepEqual(calls[0].body, { email: user.email, username: user.username, password: ' Example1! ' })
  assert.deepEqual(calls[1].body, { identifier: user.email, password: ' Example1! ' })
})

test('an existing or expired cookie is restored without confusing a server outage with logout', async () => {
  const { api } = mockApi([json({ user }), json({ error: 'Invalid or expired token' }, 401), json({ error: 'database detail' }, 500)])
  assert.deepEqual(await api.restoreSession(), user)
  assert.equal(await api.restoreSession(), null)
  await assert.rejects(api.restoreSession(), error => error instanceof ApiError && error.status === 500 && !error.message.includes('database detail'))
})

test('wrong credentials and duplicate registration retain server feedback without extra requests', async () => {
  const { api, calls } = mockApi([json({ error: 'Invalid credentials' }, 401), json({ error: 'That username is already taken' }, 409)])
  await assert.rejects(api.signIn({ identifier: 'x', password: 'wrong' }), { status: 401, message: 'Invalid credentials' })
  await assert.rejects(api.registerAndSignIn({ email: user.email, username: user.username, password: 'Example1!' }), { status: 409, message: 'That username is already taken' })
  assert.equal(calls.length, 2)
})

test('registration success followed by failed login never reports that the account needs creating again', async () => {
  const { api, calls } = mockApi([json({ user }, 201), json({ error: 'Temporary failure' }, 503)])
  await assert.rejects(api.registerAndSignIn({ ...user, password: 'Example1!' }), AccountCreatedError)
  assert.equal(calls.length, 2)
})

test('a login response alone cannot authenticate a browser that did not retain the cookie', async () => {
  const { api } = mockApi([json({ user }), json({ error: 'No token found' }, 401)])
  await assert.rejects(api.signIn({ identifier: user.email, password: 'Example1!' }), { status: 401, message: 'Sign-in could not be restored. Allow cookies for this site and try again.' })
})

test('logout is sent to the server and failures are surfaced before the UI discards the session', async () => {
  const { api, calls } = mockApi([json({ message: 'Logged out' }), json({ error: 'Temporary failure' }, 502)])
  await api.signOut()
  await assert.rejects(api.signOut(), { status: 502 })
  assert.ok(calls.every(call => call.path === '/api/auth/logout' && call.method === 'POST' && call.credentials === 'include'))
})

test('unexpected HTML, malformed users and connection failures do not establish a session', async () => {
  for (const response of [new Response('<html>Vite fallback</html>'), json({ user: { id: 17 } }), json({ user: { ...user, id: -1 } })]) {
    const { api } = mockApi([response])
    await assert.rejects(api.restoreSession(), ApiError)
  }
  const api = createAuthApi(async () => { throw new TypeError('Failed to fetch') })
  await assert.rejects(api.restoreSession(), /Could not reach the server/)
})

test('requests time out and an unmounted session check can be cancelled', async () => {
  const pendingFetch = (_path, { signal }) => new Promise((_resolve, reject) => {
    if (signal.aborted) reject(signal.reason)
    else signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  })
  await assert.rejects(createAuthApi(pendingFetch, 5).restoreSession(), /too long to respond/)
  const controller = new AbortController()
  const result = createAuthApi(pendingFetch).restoreSession({ signal: controller.signal })
  controller.abort()
  await assert.rejects(result, { name: 'AbortError' })
})

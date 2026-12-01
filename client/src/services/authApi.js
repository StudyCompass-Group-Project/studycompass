export class ApiError extends Error {
  constructor(message, status = 0) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export class AccountCreatedError extends Error {
  constructor() {
    super('Your account was created, but we could not sign you in. Use Sign In with your email and password; you do not need to create the account again.')
    this.name = 'AccountCreatedError'
  }
}

// Relative URLs use Vite's local API proxy. The server owns the HttpOnly cookie;
// neither passwords nor tokens are written to browser storage by this client.
export function createAuthApi(fetchRequest = (...args) => fetch(...args), timeoutMs = 15000) {
  async function request(path, { body, method = 'GET', signal } = {}) {
    const controller = new AbortController()
    const cancel = () => controller.abort()
    if (signal?.aborted) controller.abort()
    signal?.addEventListener('abort', cancel, { once: true })
    const timeout = setTimeout(cancel, timeoutMs)
    try {
      const response = await fetchRequest(`/api/auth/${path}`, {
        method,
        credentials: 'include',
        cache: 'no-store',
        headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: controller.signal,
      })
      const data = await response.json().catch(() => null)
      if (!response.ok) {
        const message = response.status >= 500
          ? 'The server could not complete the request. Check that the backend is running and try again.'
          : (typeof data?.error === 'string' ? data.error : 'The request could not be completed. Please try again.')
        throw new ApiError(message, response.status)
      }
      if (!data) throw new ApiError('The server returned an unexpected response. Please try again.', response.status)
      return data
    } catch (error) {
      if (signal?.aborted) throw error
      if (error instanceof ApiError) throw error
      throw new ApiError(controller.signal.aborted
        ? 'The server took too long to respond. Please try again.'
        : 'Could not reach the server. Check that the backend is running and try again.')
    } finally {
      clearTimeout(timeout)
      signal?.removeEventListener('abort', cancel)
    }
  }

  async function me(options) {
    const { user } = await request('me', options)
    if (!Number.isSafeInteger(user?.id) || user.id < 1
      || typeof user.username !== 'string' || typeof user.email !== 'string') {
      throw new ApiError('The server returned an invalid account. Please try again.')
    }
    return { id: user.id, email: user.email, username: user.username }
  }

  async function signIn({ identifier, password }) {
    await request('login', { method: 'POST', body: { identifier: identifier.trim(), password } })
    try {
      // Confirm that the browser accepted the cookie before opening the workspace.
      return await me()
    } catch (error) {
      if (error.status === 401) {
        throw new ApiError('Sign-in could not be restored. Allow cookies for this site and try again.', 401)
      }
      throw error
    }
  }

  return {
    async restoreSession(options) {
      try {
        return await me(options)
      } catch (error) {
        // Only an explicit 401 means signed out. An outage is a retryable error.
        if (error.status === 401) return null
        throw error
      }
    },
    signIn,
    async registerAndSignIn({ email, username, password }) {
      await request('register', { method: 'POST', body: {
        email: email.trim(), username: username.trim(), password,
      } })
      // Registration intentionally does not set a cookie in the existing API.
      try {
        return await signIn({ identifier: email.trim(), password })
      } catch {
        throw new AccountCreatedError()
      }
    },
    async signOut() {
      await request('logout', { method: 'POST' })
    },
  }
}

export const authApi = createAuthApi()

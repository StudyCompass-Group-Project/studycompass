import { ApiError, createApiClient } from './apiClient.js'
export { ApiError } from './apiClient.js'

export class AccountCreatedError extends Error {
  constructor() {
    super('Your account was created, but we could not sign you in. Use Sign In with your email and password; you do not need to create the account again.')
    this.name = 'AccountCreatedError'
  }
}

// Relative URLs use Vite's local API proxy. The server owns the HttpOnly cookie;
// neither passwords nor tokens are written to browser storage by this client.
export function createAuthApi(fetchRequest = (...args) => fetch(...args), timeoutMs = 15000) {
  const client = createApiClient(fetchRequest, timeoutMs)
  const request = (path, options) => client(`/auth/${path}`, options)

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

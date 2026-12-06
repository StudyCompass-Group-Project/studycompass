export class ApiError extends Error {
  constructor(message, status = 0) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export function createApiClient(fetchRequest = (...args) => fetch(...args), timeoutMs = 15000, { showServerErrors = false } = {}) {
  return async function request(path, { body, method = 'GET', signal } = {}) {
    const controller = new AbortController()
    const cancel = () => controller.abort()
    if (signal?.aborted) controller.abort()
    signal?.addEventListener('abort', cancel, { once: true })
    const timeout = setTimeout(cancel, timeoutMs)
    try {
      const response = await fetchRequest(`/api${path}`, {
        method,
        credentials: 'include',
        cache: 'no-store',
        headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: controller.signal,
      })
      const data = await response.json().catch(() => null)
      if (!response.ok) {
        const message = response.status >= 500 && !showServerErrors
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
}

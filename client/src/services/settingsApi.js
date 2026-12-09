import { ApiError, createApiClient } from './apiClient.js'

export function profileInput(values, original) {
  const username = typeof values?.username === 'string' ? values.username.trim() : ''
  const email = typeof values?.email === 'string' ? values.email.trim().toLowerCase() : ''
  const errors = {}
  if (!/^[A-Za-z0-9_.-]{3,50}$/.test(username)) {
    errors.username = 'Use 3–50 letters, numbers, underscores, dots, or hyphens.'
  }
  if (!email || email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = 'Enter a valid email address, such as name@university.edu.'
  }
  const changes = {}
  if (username !== original?.username) changes.username = username
  if (email !== original?.email) changes.email = email
  return { errors, changes }
}

function checkProfile(profile, userId) {
  if (profile?.id !== userId) throw new ApiError('The signed-in account changed. Please sign in again.', 401)
  if (typeof profile.username !== 'string' || !profile.username || typeof profile.email !== 'string' || !profile.email) {
    throw new ApiError('The saved profile could not be confirmed. Reload your profile before editing.')
  }
  return { id: profile.id, username: profile.username, email: profile.email }
}

export function createSettingsApi(fetchRequest, timeoutMs) {
  const request = createApiClient(fetchRequest, timeoutMs)
  async function loadProfile(userId, options) {
    return checkProfile(await request('/settings', options), userId)
  }
  return {
    loadProfile,
    async saveProfile(userId, values, original) {
      const { errors, changes } = profileInput(values, original)
      if (Object.keys(errors).length) throw new ApiError(Object.values(errors)[0], 400)
      if (original?.id !== userId) throw new ApiError('Reload your profile before editing.', 400)
      if (!Object.keys(changes).length) throw new ApiError('Make a change before saving.', 400)
      const latest = await loadProfile(userId)
      // Check identity before writing and avoid overwriting an edit already
      // visible in another tab. The backend still owns validation and uniqueness.
      if (Object.keys(changes).some(key => latest[key] !== original[key])) {
        const error = new ApiError('Your profile changed in another tab. Reload your profile before saving.', 409)
        error.needsReload = true
        throw error
      }
      const saved = checkProfile(await request('/settings/profile', { method: 'PATCH', body: changes }), userId)
      if (Object.entries(changes).some(([key, value]) => saved[key] !== value)) {
        throw new ApiError('The saved profile could not be confirmed. Reload your profile before editing.')
      }
      return saved
    },
  }
}

export const settingsApi = createSettingsApi()

import { ApiError, createApiClient } from './apiClient.js'
import { availabilityFromApi, availabilityToApi, validTimeZone } from '../utils/availabilityApi.js'
import { validateAvailability } from '../utils/availability.js'

function checkProfile(profile, userId, timeZone) {
  if (profile?.id !== userId) throw new ApiError('The signed-in account changed. Please sign in again.', 401)
  if (!validTimeZone(profile.timezone)) throw new ApiError('The account has an invalid time zone.')
  if (timeZone && profile.timezone !== timeZone) throw new ApiError('Your account’s time zone changed. Reload saved availability before editing.', 409)
  return profile
}

export function createAvailabilityApi(fetchRequest, timeoutMs) {
  const request = createApiClient(fetchRequest, timeoutMs)
  async function profile(userId, timeZone, options) {
    return checkProfile(await request('/settings', options), userId, timeZone)
  }
  function idPath(id) {
    if (!/^[1-9]\d*$/.test(String(id))) throw new Error('A saved block ID is required.')
    return `/availability/${id}`
  }
  return {
    async load(userId, options) {
      const [account, rows] = await Promise.all([profile(userId, null, options), request('/availability', options)])
      if (!Array.isArray(rows)) throw new ApiError('The server returned invalid availability data.')
      const blocks = rows.map(row => availabilityFromApi(row, account.timezone))
      validateAvailability(blocks)
      return { blocks, timeZone: account.timezone }
    },
    async setTimeZone(userId, timeZone) {
      if (!validTimeZone(timeZone)) throw new ApiError('Enter an IANA time zone, such as America/Los_Angeles.', 400)
      const [account, rows] = await Promise.all([profile(userId), request('/availability')])
      if (!Array.isArray(rows) || rows.length) throw new ApiError('Saved blocks already exist. Reload availability to keep their time zone unchanged.', 409)
      if (account.timezone === timeZone) return timeZone
      const updated = checkProfile(await request('/settings', { method: 'PATCH', body: { timezone: timeZone } }), userId)
      if (updated.timezone !== timeZone) throw new ApiError('The saved time zone could not be confirmed.')
      return updated.timezone
    },
    async save(userId, block, timeZone, existingId = null) {
      // Validate before making any request, and never change other records.
      let body
      try { body = availabilityToApi(block, timeZone) } catch (error) { throw new ApiError(error.message, 400) }
      const path = existingId ? idPath(existingId) : '/availability'
      await profile(userId, timeZone)
      const row = await request(path, { method: existingId ? 'PATCH' : 'POST', body })
      if (existingId && String(row?.id) !== String(existingId)) throw new ApiError('The updated block could not be confirmed.')
      return availabilityFromApi(row, timeZone)
    },
    async remove(userId, id, timeZone) {
      const path = idPath(id)
      await profile(userId, timeZone)
      await request(path, { method: 'DELETE' })
    },
  }
}

export const availabilityApi = createAvailabilityApi()

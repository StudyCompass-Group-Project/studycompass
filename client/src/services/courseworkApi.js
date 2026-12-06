import { ApiError, createApiClient } from './apiClient.js'
import { manualReviewPayload, validateSyllabusForSave } from '../utils/syllabus.js'
import { courseworkFromApi } from '../utils/coursework.js'

export function createCourseworkApi(fetchRequest, timeoutMs) {
  const request = createApiClient(fetchRequest, timeoutMs)
  async function checkAccount(userId, timeZone, options) {
    const profile = await request('/settings', options)
    if (profile?.id !== userId) throw new ApiError('The signed-in account changed. Please sign in again.', 401)
    if (profile.timezone !== timeZone) throw new ApiError('The account time zone changed. Reload StudyCompass before saving.', 409)
  }
  async function readAll(options) {
    const [courses, assignments, syllabi, sessions] = await Promise.all([
      request('/courses', options), request('/assignments', options), request('/syllabi?include_parsed=true', options),
      request('/study-sessions', options),
    ])
    return { courses, assignments, syllabi, sessions }
  }
  return {
    async load(userId, timeZone, options) {
      await checkAccount(userId, timeZone, options)
      return courseworkFromApi(await readAll(options), timeZone)
    },
    async approve(userId, draft, timeZone, confirmed) {
      if (!confirmed) throw new ApiError('Confirm that you reviewed the syllabus before saving.', 400)
      const errors = validateSyllabusForSave(draft, timeZone)
      if (Object.keys(errors).length) throw new ApiError(Object.values(errors)[0], 400)
      await checkAccount(userId, timeZone)
      const review = manualReviewPayload(draft)
      const body = { confirmed: true, timezone: timeZone, review }
      const prepared = await request('/syllabi/manual', { method: 'POST', body })
      if (!Number.isSafeInteger(prepared?.id) || prepared.id < 1 || !['pending', 'applied'].includes(prepared.status)) throw new ApiError('The saved review could not be confirmed. Reload saved coursework before trying again.')
      if (prepared.status === 'applied') {
        // A lost response can be recovered without applying the same syllabus twice.
        if (!prepared.parsed?.review || JSON.stringify(manualReviewPayload(prepared.parsed.review)) !== JSON.stringify(review)) throw new ApiError('This review was already approved with different edits. Reload saved coursework to see that version.', 409)
        return { syllabusId: prepared.id, alreadyApplied: true }
      }
      await request(`/syllabi/${prepared.id}/apply`, { method: 'POST', body })
      return { syllabusId: prepared.id, alreadyApplied: false }
    },
  }
}

export const courseworkApi = createCourseworkApi()

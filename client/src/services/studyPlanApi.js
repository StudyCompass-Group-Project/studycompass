import { ApiError, createApiClient } from './apiClient.js'
import { validatePlanOptions, estimateValue } from '../utils/studyPlan.js'

export function createStudyPlanApi(fetchRequest, timeoutMs = 120000) {
  const request = createApiClient(fetchRequest, timeoutMs, { showServerErrors: true })
  async function account(userId, timeZone, signal) {
    const profile = await request('/settings', { signal })
    if (profile?.id !== userId) throw new ApiError('The signed-in account changed. Sign in again.', 401)
    if (profile.timezone !== timeZone) throw new ApiError('Your account time zone changed. Reload StudyCompass.', 409)
  }
  return {
    async preview(userId, timeZone, options, signal) {
      const error = validatePlanOptions(options)
      if (error) throw new ApiError(error, 400)
      await account(userId, timeZone, signal)
      const preview = await request('/study-plan/generate', { method: 'POST', signal, body: {
        days: Number(options.days), day_start: options.day_start, day_end: options.day_end,
        max_session_minutes: Number(options.max_session_minutes), replace: options.replace === true, dry_run: true, timezone: timeZone,
      } })
      const validRange = item => Number.isFinite(Date.parse(item?.start_time)) && Number.isFinite(Date.parse(item?.end_time)) && Date.parse(item.end_time) > Date.parse(item.start_time)
      if (preview?.dry_run !== true || preview.timezone !== timeZone || !Array.isArray(preview.sessions) || !Array.isArray(preview.coverage)
        || preview.sessions.length > 300 || preview.sessions.some(s => !validRange(s) || !Number.isSafeInteger(s.assignment_id) || s.assignment_id < 1 || typeof s.title !== 'string')
        || preview.coverage.some(a => !Number.isSafeInteger(a.assignment_id) || typeof a.title !== 'string' || !['needed_minutes', 'scheduled_minutes', 'remaining_minutes'].every(key => Number.isFinite(a[key]) && a[key] >= 0))
        || !Array.isArray(preview.replacements) || preview.replacements.some(s => !Number.isSafeInteger(s.id) || typeof s.title !== 'string' || !validRange(s))
        || !Number.isFinite(Date.parse(preview.range_start)) || !Number.isFinite(Date.parse(preview.range_end)) || !Number.isFinite(Date.parse(preview.expires_at))
        || !Array.isArray(preview.warnings) || preview.warnings.some(w => typeof w !== 'string')
        || (preview.sessions.length && typeof preview.preview_token !== 'string')) throw new ApiError('The planner returned an invalid preview. Your saved sessions have not been changed.')
      return preview
    },
    async apply(userId, timeZone, preview, confirmed) {
      if (!confirmed || !preview?.preview_token || !preview.sessions?.length) throw new ApiError('Review and confirm a plan before saving.', 400)
      await account(userId, timeZone)
      const result = await request('/study-plan/apply', { method: 'POST', body: { confirmed: true, preview_token: preview.preview_token } })
      if (!Array.isArray(result?.sessions) || !result.sessions.length || result.sessions.some(s => !Number.isSafeInteger(s.id))) throw new ApiError('The saved plan could not be confirmed. Reload the calendar before trying again.')
      return result
    },
    async saveEstimate(userId, timeZone, id, value) {
      let hours
      try { hours = estimateValue(value) } catch (error) { throw new ApiError(error.message, 400) }
      if (!Number.isSafeInteger(id) || id < 1) throw new ApiError('Choose a saved assignment.', 400)
      await account(userId, timeZone)
      await request(`/assignments/${id}`, { method: 'PATCH', body: { estimated_hours: hours } })
      return hours
    },
    async completeSession(userId, timeZone, id, completed) {
      if (!Number.isSafeInteger(id) || id < 1 || typeof completed !== 'boolean') throw new ApiError('Choose a saved study session.', 400)
      await account(userId, timeZone)
      await request(`/study-sessions/${id}`, { method: 'PATCH', body: { completed } })
    },
  }
}
export const studyPlanApi = createStudyPlanApi()

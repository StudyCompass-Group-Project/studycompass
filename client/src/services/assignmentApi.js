import { ApiError, createApiClient } from './apiClient.js'
import { assignmentInput, assignmentSnapshot, validAssignmentId } from '../utils/assignments.js'

function checkSaved(row, id) {
  if (!validAssignmentId(row?.id) || (id && row.id !== id) || !validAssignmentId(row.course_id)
    || typeof row.title !== 'string' || typeof row.completed !== 'boolean' || !Number.isFinite(Date.parse(row.due_date)))
    throw new ApiError('The saved assignment could not be confirmed. Reload coursework before trying again.')
  return row
}
function removedIds(result) {
  const ids = result?.removed_session_ids
  if (!Array.isArray(ids) || ids.some(id => !validAssignmentId(id)))
    throw new ApiError('The session changes could not be confirmed. Reload coursework before trying again.')
  return ids
}

export function createAssignmentApi(fetchRequest, timeoutMs) {
  const request = createApiClient(fetchRequest, timeoutMs)
  async function account(userId, timeZone) {
    const profile = await request('/settings')
    if (profile?.id !== userId) throw new ApiError('The signed-in account changed. Sign in again.', 401)
    if (profile.timezone !== timeZone) throw new ApiError('Your account time zone changed. Reload StudyCompass.', 409)
  }
  function checkOriginal(original) {
    if (!validAssignmentId(original?.id)) throw new ApiError('Choose a saved assignment.', 400)
  }
  return {
    async save(userId, timeZone, values, original, removeFuture = false) {
      if (original) checkOriginal(original)
      const { errors, payload } = assignmentInput(values, original, timeZone)
      if (Object.keys(errors).length) throw new ApiError(Object.values(errors)[0], 400)
      if (!Object.keys(payload).length) {
        if (!original || !removeFuture) throw new ApiError('Make a change before saving.', 400)
        payload.title = original.title // an explicit request to clear future generated sessions
      }
      await account(userId, timeZone)
      const row = checkSaved(await request(original ? `/assignments/${original.id}` : '/assignments', {
        method: original ? 'PATCH' : 'POST', body: { ...payload, timezone: timeZone,
          ...(original ? { expected: assignmentSnapshot(original), remove_future_sessions: removeFuture === true } : {}) },
      }), original?.id)
      return { assignment: row, removed: original ? removedIds(row) : [] }
    },
    async complete(userId, timeZone, original, completed, removeFuture = false) {
      checkOriginal(original)
      if (typeof completed !== 'boolean') throw new ApiError('Choose a valid completion state.', 400)
      await account(userId, timeZone)
      const row = checkSaved(await request(`/assignments/${original.id}`, { method: 'PATCH', body: {
        completed, expected: assignmentSnapshot(original), timezone: timeZone, remove_future_sessions: removeFuture === true,
      } }), original.id)
      return { assignment: row, removed: removedIds(row) }
    },
    async remove(userId, timeZone, original, confirmed, removeFuture = false) {
      checkOriginal(original)
      if (!confirmed) throw new ApiError('Confirm assignment deletion first.', 400)
      await account(userId, timeZone)
      const result = await request(`/assignments/${original.id}`, { method: 'DELETE', body: {
        confirmed: true, expected: assignmentSnapshot(original), timezone: timeZone, remove_future_sessions: removeFuture === true,
      } })
      return { removed: removedIds(result) }
    },
  }
}
export const assignmentApi = createAssignmentApi()

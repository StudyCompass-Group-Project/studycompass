import { useCallback, useEffect, useRef, useState } from 'react'
import { courseworkApi } from '../services/courseworkApi.js'
import { studyPlanApi } from '../services/studyPlanApi.js'
import { assignmentApi } from '../services/assignmentApi.js'
import { assignmentSnapshot } from '../utils/assignments.js'

const empty = { courses: [], assignments: [], records: [], events: [], pending: [], syllabi: [], sessions: [], studyEvents: [] }
const idle = { pendingSave: false, generating: false, preview: null, planError: '', message: '', needsReload: false, error: '' }

export default function useCoursework(userId, timeZone, enabled, onSessionExpired, blocked) {
  const [state, setState] = useState({ ...empty, ...idle, timeZone: null, loaded: false, loading: true, version: 0 })
  const [retry, setRetry] = useState(0)
  const working = useRef(false), mounted = useRef(false), generating = useRef(null)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; generating.current?.abort() } }, [])

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    courseworkApi.load(userId, timeZone, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setState(current => ({ ...data, ...idle, timeZone, loaded: true, loading: false, version: current.version + 1 }))
    }).catch(error => {
      if (controller.signal.aborted) return
      if (error.status === 401) { onSessionExpired(); return }
      setState(current => ({ ...current, timeZone, loading: false, error: error.message, needsReload: true }))
    })
    return () => controller.abort()
  }, [userId, timeZone, enabled, onSessionExpired, retry])

  const reload = useCallback(() => {
    if (working.current) return
    setState(current => ({ ...current, loading: true, error: '', preview: null, planError: '', message: '' }))
    setRetry(value => value + 1)
  }, [])

  function unavailable() {
    if (working.current || blocked || state.loading) return 'Wait for the current request to finish.'
    if (!state.loaded || state.needsReload || state.timeZone !== timeZone) return 'Reload saved coursework before continuing.'
    return ''
  }

  async function write(action) {
    const error = unavailable()
    if (error) return error
    working.current = true
    setState(current => ({ ...current, pendingSave: true, error: '', planError: '', message: '', preview: null }))
    try {
      const { verify, message = '' } = await action()
      const data = await courseworkApi.load(userId, timeZone)
      if (!verify(data)) throw new Error('The saved result could not be confirmed.')
      if (mounted.current) setState(current => ({ ...data, ...idle, timeZone, loaded: true, loading: false, message, version: current.version + 1 }))
      return ''
    } catch (error) {
      if (!mounted.current) return error.message
      if (error.status === 401) { onSessionExpired(); return 'Your session expired. Sign in again.' }
      const uncertain = ![400, 403, 422].includes(error.status)
      const message = uncertain ? error.message + ' Reload saved coursework and sessions to check the result before trying again.' : error.message
      setState(current => ({ ...current, pendingSave: false, needsReload: uncertain, error: uncertain ? message : '' }))
      return message
    } finally { working.current = false }
  }

  function approve(draft, confirmed) {
    return write(async () => {
      await courseworkApi.approve(userId, draft, timeZone, confirmed)
      return { verify: data => data.syllabi.some(row => row.status === 'applied' && row.parsed?.manual_draft_id === draft.id) }
    })
  }
  function saveEstimate(id, value) {
    return write(async () => {
      const hours = await studyPlanApi.saveEstimate(userId, timeZone, id, value)
      return { verify: data => data.assignments.some(row => row.id === id && row.estimated_hours === hours), message: 'Study-time estimate saved.' }
    })
  }
  function completeSession(id, completed) {
    return write(async () => {
      await studyPlanApi.completeSession(userId, timeZone, id, completed)
      return { verify: data => data.sessions.some(row => row.id === id && row.completed === completed) }
    })
  }
  function assignmentResult(result, message) {
    const { assignment, removed } = result
    return { verify: data => data.assignments.some(row => row.id === assignment.id &&
      JSON.stringify(assignmentSnapshot(row)) === JSON.stringify(assignmentSnapshot(assignment))) && removed.every(id => !data.sessions.some(row => row.id === id)),
      message: `${message}${removed.length ? ` ${removed.length} upcoming generated study sessions removed.` : ''}` }
  }
  function saveAssignment(values, original, removeFuture) {
    return write(async () => assignmentResult(await assignmentApi.save(userId, timeZone, values, original, removeFuture),
      original ? 'Assignment updated. Review your study plan if its deadline or estimate changed.' : 'Assignment added. Open the planner to schedule its study time.'))
  }
  function completeAssignment(original, completed, removeFuture) {
    return write(async () => assignmentResult(await assignmentApi.complete(userId, timeZone, original, completed, removeFuture),
      completed ? 'Assignment marked completed.' : 'Assignment reopened. It is eligible for planning again.'))
  }
  function deleteAssignment(original, confirmed, removeFuture) {
    return write(async () => {
      const { removed } = await assignmentApi.remove(userId, timeZone, original, confirmed, removeFuture)
      return { verify: data => !data.assignments.some(row => row.id === original.id) && removed.every(id => !data.sessions.some(row => row.id === id)),
        message: `Assignment deleted.${removed.length ? ` ${removed.length} upcoming generated study sessions removed.` : ''} Retained study sessions remain on your calendar.` }
    })
  }
  function applyPlan(confirmed) {
    const preview = state.preview
    return write(async () => {
      const saved = await studyPlanApi.apply(userId, timeZone, preview, confirmed)
      return { verify: data => saved.sessions.every(row => data.sessions.some(item => item.id === row.id)),
        message: saved.sessions.length + ' study sessions saved to your account.' }
    })
  }

  async function previewPlan(options) {
    const error = unavailable()
    if (error) return error
    working.current = true
    const controller = new AbortController()
    generating.current = controller
    setState(current => ({ ...current, pendingSave: true, generating: true, preview: null, planError: '', message: '' }))
    try {
      const preview = await studyPlanApi.preview(userId, timeZone, options, controller.signal)
      if (!controller.signal.aborted && mounted.current) setState(current => ({ ...current, preview }))
      return ''
    } catch (error) {
      if (controller.signal.aborted || !mounted.current) return ''
      if (error.status === 401) { onSessionExpired(); return 'Your session expired. Sign in again.' }
      setState(current => ({ ...current, planError: error.message }))
      return error.message
    } finally {
      if (generating.current === controller) {
        generating.current = null
        working.current = false
        if (mounted.current) setState(current => ({ ...current, pendingSave: false, generating: false }))
      }
    }
  }
  function cancelPreview() {
    if (!generating.current) return
    generating.current?.abort()
    generating.current = null
    working.current = false
    setState(current => ({ ...current, pendingSave: false, generating: false, preview: null, planError: '', message: 'Preview cancelled. Saved sessions are unchanged.' }))
  }
  function discardPreview() {
    if (!working.current) setState(current => ({ ...current, preview: null, planError: '', message: '' }))
  }

  const current = state.timeZone === timeZone
  return { ...(current ? state : { ...empty, ...idle, loaded: false, loading: true, version: state.version }),
    approve, reload, saveEstimate, saveAssignment, completeAssignment, deleteAssignment, previewPlan, applyPlan, completeSession, cancelPreview, discardPreview }
}

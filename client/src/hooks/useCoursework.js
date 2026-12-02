import { useCallback, useEffect, useRef, useState } from 'react'
import { courseworkApi } from '../services/courseworkApi.js'

const empty = { courses: [], assignments: [], records: [], events: [], pending: [], syllabi: [] }

export default function useCoursework(userId, timeZone, enabled, onSessionExpired, blocked) {
  const [state, setState] = useState({ ...empty, timeZone: null, loaded: false, loading: true, pendingSave: false, error: '', needsReload: false })
  const [retry, setRetry] = useState(0)
  const working = useRef(false)
  const mounted = useRef(false)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    courseworkApi.load(userId, timeZone, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setState({ ...data, timeZone, loaded: true, loading: false, pendingSave: false, error: '', needsReload: false })
    }).catch(error => {
      if (controller.signal.aborted) return
      if (error.status === 401) { onSessionExpired(); return }
      setState(current => ({ ...current, timeZone, loading: false, error: error.message, needsReload: true }))
    })
    return () => controller.abort()
  }, [userId, timeZone, enabled, onSessionExpired, retry])

  const reload = useCallback(() => {
    if (working.current) return
    setState(current => ({ ...current, loading: true, error: '' }))
    setRetry(value => value + 1)
  }, [])

  async function approve(draft, confirmed) {
    if (working.current || blocked || state.loading) return 'Wait for the current request to finish.'
    if (!state.loaded || state.needsReload || state.timeZone !== timeZone) return 'Reload saved coursework before approving this review.'
    working.current = true
    setState(current => ({ ...current, pendingSave: true, error: '' }))
    try {
      await courseworkApi.approve(userId, draft, timeZone, confirmed)
      const data = await courseworkApi.load(userId, timeZone)
      if (!data.syllabi.some(row => row.status === 'applied' && row.parsed?.manual_draft_id === draft.id)) throw new Error('The approved syllabus could not be confirmed.')
      if (mounted.current) setState({ ...data, timeZone, loaded: true, loading: false, pendingSave: false, error: '', needsReload: false })
      return ''
    } catch (error) {
      if (!mounted.current) return error.message
      if (error.status === 401) { onSessionExpired(); return 'Your session expired. Sign in again.' }
      const uncertain = error.status !== 400
      const message = uncertain ? `${error.message} Reload saved coursework to check whether approval completed before trying again.` : error.message
      setState(current => ({ ...current, pendingSave: false, needsReload: uncertain, error: uncertain ? message : '' }))
      return message
    } finally { working.current = false }
  }

  const current = state.timeZone === timeZone
  return { ...(current ? state : { ...empty, loaded: false, loading: true, pendingSave: false, error: '', needsReload: false }), approve, reload }
}

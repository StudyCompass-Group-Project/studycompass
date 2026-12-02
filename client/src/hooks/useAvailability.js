import { useCallback, useEffect, useRef, useState } from 'react'
import { availabilityApi } from '../services/availabilityApi.js'

const skipKey = 'studycompass.availability.skipped.v1'
const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

export default function useAvailability(userId, storage, onSessionExpired, signingOut = false) {
  const [state, setState] = useState({ blocks: [], timeZone: deviceZone(), loaded: false,
    loading: true, pending: false, error: '', needsReload: false, completed: false, version: 0,
    needsTimeZoneChoice: false })
  const [retry, setRetry] = useState(0)
  const working = useRef(false)
  const mounted = useRef(false)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    availabilityApi.load(userId, { signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return
      let skipped = false
      try { skipped = storage.getItem(skipKey) === 'true' } catch { /* Optional tab-local progress. */ }
      setState(current => ({ ...current, ...data, loaded: true, loading: false, pending: false,
        error: '', needsReload: false, completed: data.blocks.length > 0 || skipped,
        needsTimeZoneChoice: !data.blocks.length && data.timeZone === 'UTC' && deviceZone() !== 'UTC',
        version: current.version + 1 }))
    }).catch(error => {
      if (controller.signal.aborted) return
      if (error.status === 401) { onSessionExpired(); return }
      setState(current => ({ ...current, loading: false, error: error.message, needsReload: true }))
    })
    return () => controller.abort()
  }, [userId, storage, onSessionExpired, retry])

  const reload = useCallback(() => {
    if (working.current) return
    setState(current => ({ ...current, loading: true, error: '' }))
    setRetry(value => value + 1)
  }, [])

  async function mutate(action, apply) {
    if (signingOut) return 'Wait for sign-out to finish.'
    if (working.current || state.loading) return 'Wait for the current request to finish.'
    if (state.needsReload || !state.loaded) return 'Reload saved availability before editing.'
    working.current = true
    setState(current => ({ ...current, pending: true, error: '' }))
    try {
      const result = await action()
      if (mounted.current) setState(current => ({ ...apply(current, result), pending: false }))
      return ''
    } catch (error) {
      if (!mounted.current) return error.message
      if (error.status === 401) { onSessionExpired(); return 'Your session expired. Sign in again.' }
      // A timed-out POST may already have committed. Require a GET before another
      // write; never retry it automatically or pretend the prior schedule changed.
      const uncertain = error.status !== 400
      const message = uncertain
        ? `${error.message} Reload saved availability to check the result before trying again. Reloading also clears the current form.`
        : error.message
      setState(current => ({ ...current, pending: false, needsReload: uncertain, error: uncertain ? message : '' }))
      return message
    } finally {
      working.current = false
    }
  }

  function save(block, existingId) {
    if (state.needsTimeZoneChoice) return Promise.resolve('Choose and save your schedule’s time zone first.')
    return mutate(() => availabilityApi.save(userId, block, state.timeZone, existingId), (current, saved) => ({
      ...current, completed: true, blocks: existingId
        ? current.blocks.map(item => item.id === existingId ? saved : item)
        : [...current.blocks, saved],
    }))
  }

  function remove(id) {
    return mutate(() => availabilityApi.remove(userId, id, state.timeZone), current => ({
      ...current, blocks: current.blocks.filter(block => block.id !== id),
    }))
  }

  function setTimeZone(timeZone) {
    return mutate(() => availabilityApi.setTimeZone(userId, timeZone), (current, saved) => ({
      ...current, timeZone: saved, needsTimeZoneChoice: false, version: current.version + 1,
    }))
  }

  function complete() {
    if (signingOut) return 'Wait for sign-out to finish.'
    if (working.current || state.loading || state.needsReload || !state.loaded) return 'Wait for availability to load or finish saving before continuing.'
    if (state.needsTimeZoneChoice) return 'Choose and save your schedule’s time zone first.'
    // The API treats availability as optional and derives completion from real
    // blocks. Remember an empty-schedule skip only in this tab, never fake a row.
    try { storage.setItem(skipKey, 'true') } catch { /* Continuing is still allowed. */ }
    setState(current => ({ ...current, completed: true }))
    return ''
  }

  return { ...state, save, remove, setTimeZone, complete, reload }
}

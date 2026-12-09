import { useCallback, useEffect, useRef, useState } from 'react'
import UserLogin from './pages/UserLogin.jsx'
import OnboardingStudyAvailability from './pages/OnboardingStudyAvailability.jsx'
import CalendarDashboard from './pages/CalendarDashboard.jsx'
import OnboardingSyllabusUpload from './pages/OnboardingSyllabusUpload.jsx'
import SyllabusManualReview from './pages/SyllabusManualReview.jsx'
import Courses from './pages/courses.jsx'
import StudyCompassSettings from './pages/StudyCompassSettings.jsx'
import StudyPlan from './pages/StudyPlan.jsx'
import AssignmentEditor from './components/assignments/AssignmentEditor.jsx'
import { readAvailability } from './utils/availability.js'
import { emptySyllabusState, readSyllabusState, writeSyllabusState } from './utils/syllabus.js'
import { authApi } from './services/authApi.js'
import { ApiError } from './services/apiClient.js'
import { settingsApi } from './services/settingsApi.js'
import { createAccountStorage, initialWorkspaceRoute, workspaceRoutes } from './utils/accountStorage.js'
import { SessionContext } from './components/auth/SessionContext.jsx'
import SessionControls from './components/auth/SessionControls.jsx'
import useAvailability from './hooks/useAvailability.js'
import useCoursework from './hooks/useCoursework.js'
import { courseLabel } from './utils/coursework.js'
import { localDateTime } from './utils/availabilityApi.js'
import './components/auth/SessionControls.css'

const routeFromHash = () => window.location.hash.replace(/^#\//, '')

export default function App() {
  const [session, setSession] = useState({ status: 'loading', user: null, error: '' })
  const [retry, setRetry] = useState(0)
  const [logoutPending, setLogoutPending] = useState(false)
  const [logoutError, setLogoutError] = useState('')
  const loggingOut = useRef(false)
  const sessionExpired = useCallback(() => {
    setSession({ status: 'anonymous', user: null, error: 'Your session expired or the signed-in account changed. Please sign in again.' })
    window.location.hash = '/login'
  }, [])
  const profileUpdated = useCallback(profile => {
    setSession(current => {
      if (current.status !== 'authenticated' || current.user?.id !== profile.id) return current
      if (current.user.username === profile.username && current.user.email === profile.email) return current
      return { ...current, user: { id: profile.id, username: profile.username, email: profile.email } }
    })
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    authApi.restoreSession({ signal: controller.signal }).then(user => {
      if (!controller.signal.aborted) setSession({ status: user ? 'authenticated' : 'anonymous', user, error: '' })
    }).catch(error => {
      if (!controller.signal.aborted) setSession({ status: 'error', user: null, error: error.message })
    })
    return () => controller.abort()
  }, [retry])

  async function authenticate(action, values) {
    const user = await action(values)
    setLogoutError('')
    setSession({ status: 'authenticated', user, error: '' })
  }

  async function logout() {
    if (loggingOut.current) return
    loggingOut.current = true
    setLogoutPending(true)
    setLogoutError('')
    try {
      await authApi.signOut()
      setSession({ status: 'anonymous', user: null, error: '' })
      window.location.hash = '/login'
    } catch (error) {
      setLogoutError(error.message)
    } finally {
      loggingOut.current = false
      setLogoutPending(false)
    }
  }

  if (session.status === 'loading' || session.status === 'error') {
    return <main className="sc-session-status"><div>
      <h1>StudyCompass</h1>
      {session.status === 'loading' ? <p role="status">Checking your session…</p> : <>
        <p role="alert">{session.error}</p>
        <button type="button" onClick={() => {
          setSession({ status: 'loading', user: null, error: '' })
          setRetry(current => current + 1)
        }}>Retry connection</button>
      </>}
    </div></main>
  }
  if (!session.user) return <UserLogin
    message={session.error}
    onSignIn={values => authenticate(authApi.signIn, values)}
    onRegister={values => authenticate(authApi.registerAndSignIn, values)} />

  // Remount all workspace state when the authenticated account changes. A URL
  // alone never renders protected pages while /me is pending or signed out.
  return <Workspace key={session.user.id} user={session.user} onLogout={logout}
    onSessionExpired={sessionExpired} onProfileUpdated={profileUpdated}
    logoutPending={logoutPending} logoutError={logoutError} />
}

function Workspace({ user, onLogout, onSessionExpired, onProfileUpdated, logoutPending, logoutError }) {
  const [storage] = useState(() => createAccountStorage(user.id))
  const [profilePending, setProfilePending] = useState(false)
  const profileWorking = useRef(false)
  // One availability source feeds both pages. The planner must use these same
  // blocks with utils/availability.js, rather than maintain a second copy.
  const [previousPreview] = useState(() => readAvailability(storage))
  const availability = useAvailability(user.id, storage, onSessionExpired, logoutPending || profilePending)
  const coursework = useCoursework(user.id, availability.timeZone, availability.loaded, onSessionExpired, logoutPending || availability.pending || profilePending)
  const [syllabus, setSyllabus] = useState(() => readSyllabusState(storage))
  const [sourceFile, setSourceFile] = useState(null)
  const [syllabusSaveError, setSyllabusSaveError] = useState('')
  const alreadyApplied = draft => draft && coursework.syllabi.some(row => row.status === 'applied' && row.parsed?.manual_draft_id === draft.id)
  const draft = (alreadyApplied(syllabus.draft) ? null : syllabus.draft) || coursework.pending[0] || null
  const entryRoute = initialWorkspaceRoute('', availability, { draft, courses: coursework.courses })
  const [selectedCourse, setSelectedCourse] = useState('all')
  const [calendarStart, setCalendarStart] = useState(null)
  const [calendarRevision, setCalendarRevision] = useState(0)
  const [assignmentEditor, setAssignmentEditor] = useState(null)
  const [requestedRoute, setRoute] = useState(() => workspaceRoutes.includes(routeFromHash()) ? routeFromHash() : null)
  const route = requestedRoute ?? entryRoute
  const assignmentBusy = logoutPending || profilePending || availability.pending || coursework.pendingSave || coursework.loading || coursework.needsReload || !coursework.loaded || Boolean(coursework.error)

  async function saveProfile(values, original) {
    if (profileWorking.current || logoutPending || availability.pending || coursework.pendingSave) {
      throw new ApiError('Wait for the current save or sign-out to finish.', 400)
    }
    profileWorking.current = true
    setProfilePending(true)
    try {
      const saved = await settingsApi.saveProfile(user.id, values, original)
      // This stays mounted if the user navigates while saving. Update the shared
      // identity without remounting coursework or discarding a syllabus draft.
      onProfileUpdated(saved)
      return saved
    } catch (error) {
      if (error.status === 401) onSessionExpired()
      throw error
    } finally {
      profileWorking.current = false
      setProfilePending(false)
    }
  }

  function editAssignment(id) {
    if (assignmentBusy) return
    const assignment = coursework.assignments.find(item => item.id === id)
    if (assignment) setAssignmentEditor({ assignment, event: coursework.events.find(item => item.assignmentId === id) })
  }
  function addAssignment(courseId) {
    if (!assignmentBusy && coursework.courses.length) setAssignmentEditor({ courseId })
  }
  async function saveAssignment(values, original, removeFuture) {
    const error = await coursework.saveAssignment(values, original, removeFuture)
    if (!error && route === 'calendar-dashboard' && (!original || values.changeDeadline)) {
      setCalendarStart(values.dueDate); setSelectedCourse('all'); setCalendarRevision(value => value + 1)
    }
    return error
  }

  useEffect(() => {
    const handleRoute = () => {
      const next = routeFromHash()
      if (workspaceRoutes.includes(next)) {
        setRoute(next)
        window.scrollTo(0, 0)
      } else if (!window.location.hash || window.location.hash === '#' || window.location.hash.startsWith('#/')) {
        // Signed-in users return to their workspace; in-page anchors stay put.
        window.history.replaceState(null, '', `#/${entryRoute}`)
        setRoute(entryRoute)
      }
    }
    window.addEventListener('hashchange', handleRoute)
    if (availability.loaded && coursework.loaded && !workspaceRoutes.includes(routeFromHash())) {
      window.location.hash = `/${entryRoute}`
    }
    return () => window.removeEventListener('hashchange', handleRoute)
  }, [entryRoute, availability.loaded, coursework.loaded])

  useEffect(() => {
    if (!syllabusSaveError) return
    const warn = event => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [syllabusSaveError])

  function saveSyllabus(next, keepDraftInMemory = false) {
    try {
      writeSyllabusState(next, storage)
      setSyllabus({ ...next, error: '' })
      setSyllabusSaveError('')
      return ''
    } catch {
      if (keepDraftInMemory) setSyllabus(next)
      const message = 'We could not save your syllabus changes in this tab. Allow browser storage and try again. Previously saved calendar items have not been changed.'
      setSyllabusSaveError(message)
      return message
    }
  }

  function updateDraft(draft) {
    if (coursework.pendingSave || profileWorking.current) return 'Wait for the current save to finish before starting another review.'
    if (syllabus.error) return syllabus.error
    return saveSyllabus({ ...syllabus, draft }, true)
  }

  async function confirmReview(draft, confirmed) {
    if (syllabus.error) return syllabus.error
    const error = await coursework.approve(draft, confirmed)
    if (error) return error
    const next = { ...syllabus, draft: null, error: '' }
    // Approval is already committed in Neon. A cache failure must not make it
    // appear to have failed or invite duplicate submission.
    try { writeSyllabusState(next, storage) } catch { /* Applied IDs suppress stale cached drafts after reload. */ }
    setSyllabus(next)
    setSyllabusSaveError('')
    setSourceFile(null)
    setSelectedCourse('all')
    window.location.hash = '/calendar-dashboard'
    return ''
  }

  function logout() {
    if (availability.pending || coursework.pendingSave || profileWorking.current) return
    if (syllabusSaveError && !window.confirm('Your latest syllabus edits could not be saved. Sign out and discard those unsaved edits?')) return
    return onLogout()
  }

  return <SessionContext.Provider value={{ user, onLogout: logout, logoutPending, logoutError, operationPending: availability.pending || coursework.pendingSave || profilePending }}>
    {renderPage()}
    {assignmentEditor && <AssignmentEditor key={assignmentEditor.assignment?.id ?? 'new'} {...assignmentEditor}
      courses={coursework.courses} sessions={coursework.sessions} timeZone={availability.timeZone}
      busy={logoutPending || profilePending || availability.pending || coursework.pendingSave || coursework.loading}
      needsReload={coursework.needsReload} onReload={coursework.reload}
      onSave={saveAssignment} onComplete={coursework.completeAssignment} onDelete={coursework.deleteAssignment}
      onClose={() => setAssignmentEditor(null)} />}
  </SessionContext.Provider>

  function renderPage() {
    if (!availability.loaded || (route === 'study-plan' && availability.error)) return <main className="sc-session-status"><div>
      <SessionControls />
      <h1>Study availability</h1>
      {availability.loading ? <p role="status">Loading your saved availability…</p> : <>
        <p role="alert">{availability.error}</p>
        <button type="button" onClick={availability.reload}>Reload saved availability</button>
      </>}
    </div></main>
    if (route === 'courses') return <Courses courses={coursework.courses} events={coursework.events}
      loading={coursework.loading} error={coursework.error} onReload={coursework.reload}
      onAddAssignment={addAssignment} onEditAssignment={editAssignment} assignmentBusy={assignmentBusy} message={coursework.message}
      timeZone={availability.timeZone} onViewCourse={course => { setSelectedCourse(courseLabel(course)); setCalendarStart(null); window.location.hash = '/calendar-dashboard' }} />
    if (route === 'settings') return <StudyCompassSettings timeZone={availability.timeZone}
      availabilityError={availability.error} availabilityLoading={availability.loading}
      busy={logoutPending || profilePending || availability.pending || coursework.pendingSave}
      onSaveProfile={saveProfile} onProfileLoaded={onProfileUpdated} onSessionExpired={onSessionExpired} />
    if (route === 'study-plan') return <StudyPlan data={coursework} timeZone={availability.timeZone}
      busy={logoutPending || profilePending || availability.pending || availability.loading || Boolean(availability.error)}
      onSaved={start => { setSelectedCourse('all'); setCalendarStart(start ? localDateTime(start, availability.timeZone).date : null); window.location.hash = '/calendar-dashboard' }} />
    if (route === 'calendar-dashboard') {
      const events = [...coursework.events, ...coursework.studyEvents]
      const today = localDateTime(new Date(), availability.timeZone).date
      return (
        <CalendarDashboard
          key={calendarRevision}
          events={events}
          reviewedCourses={coursework.records}
          initialDate={calendarStart || events.filter(event => !event.completed && event.date >= today && (selectedCourse === 'all' || event.course === selectedCourse)).map(event => event.date).sort()[0]}
          initialCourse={selectedCourse}
          planMessage={coursework.message}
          onCompleteSession={coursework.completeSession}
          onEditAssignment={editAssignment} onAddAssignment={() => addAssignment()}
          canAddAssignment={coursework.courses.length > 0} assignmentBusy={assignmentBusy}
          sessionBusy={coursework.pendingSave || coursework.needsReload || coursework.loading || availability.pending || logoutPending || profilePending}
          syllabusEnabled
          availability={availability.blocks}
          error={availability.error || coursework.error}
          loading={availability.loading || coursework.loading}
          onRetry={() => { availability.reload(); coursework.reload() }}
          availabilityEnabled
          availabilityTimeZone={availability.timeZone}
        />
      )
    }
    const syllabusRoute = route === 'syllabus-upload' || route === 'syllabus-review'
    if (syllabusRoute && (!coursework.loaded || coursework.error)) return <main className="sc-session-status"><div>
      <SessionControls /><h1>Saved coursework</h1>
      {coursework.loading ? <p role="status">Loading your saved courses and reviews…</p> : <>
        <p role="alert">{coursework.error}</p><button type="button" onClick={coursework.reload}>Reload saved coursework</button>
      </>}
    </div></main>
    if (syllabusRoute && availability.completed && !availability.error) {
      if (route === 'syllabus-review' && !syllabus.error)
        return <SyllabusManualReview key={draft?.id ?? 'empty'} draft={draft} file={sourceFile} onFile={setSourceFile}
          onChange={updateDraft} onApprove={confirmReview} saveError={syllabusSaveError}
          busy={coursework.pendingSave || logoutPending || availability.pending || profilePending} timeZone={availability.timeZone} />
      return <OnboardingSyllabusUpload draft={draft} loadError={syllabus.error}
        timeZone={availability.timeZone}
        previousCourses={syllabus.courses.filter(record => !alreadyApplied(record))}
        pendingReviews={coursework.pending.filter(record => record.id !== draft?.id)}
        saveError={syllabusSaveError}
        onReset={() => {
          const error = saveSyllabus(emptySyllabusState())
          if (!error) setSourceFile(null)
          return error
        }}
        onReady={(draft, file) => {
          if (coursework.pendingSave || profileWorking.current) return 'Wait for the current save to finish before starting another review.'
          const error = updateDraft(draft)
          setSourceFile(file)
          if (!error) window.location.hash = '/syllabus-review'
          return error
        }} />
    }
    if (route === 'onboarding-study-availability' || syllabusRoute) {
      return (
        <OnboardingStudyAvailability
          key={availability.version}
          availability={availability}
          previousPreview={previousPreview.blocks}
          signingOut={logoutPending || coursework.pendingSave || profilePending}
          onSave={availability.save}
          onRemove={availability.remove}
          onReload={availability.reload}
          onTimeZone={availability.setTimeZone}
          onContinue={() => {
            const error = availability.complete()
            if (!error) window.location.hash = '/syllabus-upload'
            return error
          }}
        />
      )
    }
    return null
  }
}

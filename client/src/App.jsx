import { useCallback, useEffect, useRef, useState } from 'react'
import UserLogin from './pages/UserLogin.jsx'
import OnboardingStudyAvailability from './pages/OnboardingStudyAvailability.jsx'
import CalendarDashboard from './pages/CalendarDashboard.jsx'
import OnboardingSyllabusUpload from './pages/OnboardingSyllabusUpload.jsx'
import SyllabusManualReview from './pages/SyllabusManualReview.jsx'
import Courses from './pages/courses.jsx'
import StudyCompassSettings from './pages/StudyCompassSettings.jsx'
import { readAvailability } from './utils/availability.js'
import { approveSyllabus, emptySyllabusState, readSyllabusState, syllabusCalendarEvents, writeSyllabusState } from './utils/syllabus.js'
import { authApi } from './services/authApi.js'
import { createAccountStorage, initialWorkspaceRoute, workspaceRoutes } from './utils/accountStorage.js'
import { SessionContext } from './components/auth/SessionContext.jsx'
import SessionControls from './components/auth/SessionControls.jsx'
import useAvailability from './hooks/useAvailability.js'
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
    onSessionExpired={sessionExpired}
    logoutPending={logoutPending} logoutError={logoutError} />
}

function Workspace({ user, onLogout, onSessionExpired, logoutPending, logoutError }) {
  const [storage] = useState(() => createAccountStorage(user.id))
  // One availability source feeds both pages. The planner must use these same
  // blocks with utils/availability.js, rather than maintain a second copy.
  const [previousPreview] = useState(() => readAvailability(storage))
  const availability = useAvailability(user.id, storage, onSessionExpired, logoutPending)
  const [syllabus, setSyllabus] = useState(() => readSyllabusState(storage))
  const [sourceFile, setSourceFile] = useState(null)
  const [syllabusSaveError, setSyllabusSaveError] = useState('')
  const entryRoute = initialWorkspaceRoute('', availability, syllabus)
  const [requestedRoute, setRoute] = useState(() => workspaceRoutes.includes(routeFromHash()) ? routeFromHash() : null)
  const route = requestedRoute ?? entryRoute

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
    if (availability.loaded && !workspaceRoutes.includes(routeFromHash())) {
      window.location.hash = `/${entryRoute}`
    }
    return () => window.removeEventListener('hashchange', handleRoute)
  }, [entryRoute, availability.loaded])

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
    if (syllabus.error) return syllabus.error
    return saveSyllabus({ ...syllabus, draft }, true)
  }

  function confirmReview(draft, confirmed) {
    if (syllabus.error) return syllabus.error
    try {
      const next = approveSyllabus(syllabus, draft, confirmed)
      const error = saveSyllabus(next)
      if (!error) {
        setSourceFile(null)
        window.location.hash = '/calendar-dashboard'
      }
      return error
    } catch (error) {
      return error.message
    }
  }

  function logout() {
    if (availability.pending) return
    if (syllabusSaveError && !window.confirm('Your latest syllabus edits could not be saved. Sign out and discard those unsaved edits?')) return
    return onLogout()
  }

  return <SessionContext.Provider value={{ user, onLogout: logout, logoutPending, logoutError, operationPending: availability.pending }}>
    {renderPage()}
  </SessionContext.Provider>

  function renderPage() {
    if (!availability.loaded) return <main className="sc-session-status"><div>
      <SessionControls />
      <h1>Study availability</h1>
      {availability.loading ? <p role="status">Loading your saved availability…</p> : <>
        <p role="alert">{availability.error}</p>
        <button type="button" onClick={availability.reload}>Reload saved availability</button>
      </>}
    </div></main>
    if (route === 'courses') return <Courses />
    if (route === 'settings') return <StudyCompassSettings />
    if (route === 'calendar-dashboard') {
      return (
        <CalendarDashboard
          events={syllabusCalendarEvents(syllabus.courses)}
          reviewedCourses={syllabus.courses}
          initialDate={syllabus.courses.at(-1)?.deadlines.map(item => item.date).sort()[0]}
          syllabusEnabled
          availability={availability.blocks}
          error={availability.error || syllabus.error}
          loading={availability.loading}
          onRetry={availability.reload}
          availabilityEnabled
          availabilityTimeZone={availability.timeZone}
        />
      )
    }
    const syllabusRoute = route === 'syllabus-upload' || route === 'syllabus-review'
    if (syllabusRoute && availability.completed && !availability.error) {
      if (route === 'syllabus-review' && !syllabus.error)
        return <SyllabusManualReview draft={syllabus.draft} file={sourceFile} onFile={setSourceFile}
          onChange={updateDraft} onApprove={confirmReview} saveError={syllabusSaveError} />
      return <OnboardingSyllabusUpload draft={syllabus.draft} loadError={syllabus.error}
        saveError={syllabusSaveError}
        onReset={() => {
          const error = saveSyllabus(emptySyllabusState())
          if (!error) setSourceFile(null)
          return error
        }}
        onReady={(draft, file) => {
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
          signingOut={logoutPending}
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

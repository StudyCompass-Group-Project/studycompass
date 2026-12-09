import { useEffect, useRef, useState } from 'react'
import SessionControls from '../components/auth/SessionControls.jsx'
import { useSession } from '../components/auth/SessionContext.jsx'
import WorkspaceNavigation from '../components/navigation/WorkspaceNavigation.jsx'
import Icon from '../components/calendar/Icon.jsx'
import { profileInput, settingsApi } from '../services/settingsApi.js'

const actionClass = 'inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50'
const inputClass = 'mt-2 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 outline-none focus:border-gray-900 focus:ring-1 focus:ring-gray-900 disabled:bg-gray-50 aria-invalid:border-red-600'
const repository = 'https://github.com/StudyCompass-Group-Project/studycompass'

function ComingSoon() {
  return <span className="shrink-0 rounded-full border border-gray-200 bg-gray-50 px-2.5 py-1 text-[11px] font-medium text-gray-600">Coming soon</span>
}

function Section({ id, title, description, icon, future = false, children }) {
  return <section aria-labelledby={id} className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6">
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-700"><Icon name={icon} size={19} /></span>
        <div><h2 id={id} className="text-base font-semibold text-gray-900">{title}</h2><p className="mt-1 max-w-md text-sm leading-5 text-gray-500">{description}</p></div>
      </div>
      {future && <ComingSoon />}
    </div>
    {children}
  </section>
}

export default function StudyCompassSettings({ timeZone, availabilityError, availabilityLoading, busy = false, onSaveProfile, onProfileLoaded, onSessionExpired }) {
  const { user } = useSession()
  const initials = [...user.username].slice(0, 2).join('').toUpperCase()
  const [profile, setProfile] = useState(null)
  const [values, setValues] = useState({ username: '', email: '' })
  const [loading, setLoading] = useState(true)
  const [retry, setRetry] = useState(0)
  const [saving, setSaving] = useState(false)
  const [needsReload, setNeedsReload] = useState(false)
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const mounted = useRef(false)
  const working = useRef(false)
  const dirty = Boolean(profile && Object.keys(profileInput(values, profile).changes).length)

  useEffect(() => {
    mounted.current = true
    document.title = 'StudyCompass | Settings'
    document.getElementById('settings-heading')?.focus()
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    settingsApi.loadProfile(user.id, { signal: controller.signal }).then(saved => {
      if (controller.signal.aborted) return
      setProfile(saved)
      setValues({ username: saved.username, email: saved.email })
      setLoading(false)
      setNeedsReload(false)
      setError('')
      setErrors({})
      onProfileLoaded(saved)
    }).catch(failure => {
      if (controller.signal.aborted) return
      if (failure.status === 401) { onSessionExpired(); return }
      setLoading(false)
      setNeedsReload(true)
      setError(failure.message)
    })
    return () => controller.abort()
  }, [user.id, retry, onProfileLoaded, onSessionExpired])

  function change(field, value) {
    setValues(current => ({ ...current, [field]: value }))
    setErrors(current => ({ ...current, [field]: '' }))
    setError('')
    setMessage('')
  }

  async function save(event) {
    event.preventDefault()
    if (busy || loading || needsReload || working.current || !profile) return
    const { errors: validation } = profileInput(values, profile)
    setErrors(validation)
    setError('')
    setMessage('')
    if (Object.keys(validation).length) {
      document.getElementById(`settings-${Object.keys(validation)[0]}`)?.focus()
      return
    }
    if (!dirty) return
    working.current = true
    setSaving(true)
    try {
      const saved = await onSaveProfile(values, profile)
      if (!mounted.current) return
      setProfile(saved)
      setValues({ username: saved.username, email: saved.email })
      setMessage('Profile saved. Use your updated username or email the next time you sign in.')
    } catch (failure) {
      if (!mounted.current || failure.status === 401) return
      const uncertain = !failure.status || failure.status >= 500
      setNeedsReload(uncertain || Boolean(failure.needsReload))
      setError(failure.message + (uncertain ? ' Your change may have saved. Reload your profile to check before editing again.' : ''))
    } finally {
      working.current = false
      if (mounted.current) setSaving(false)
    }
  }

  return <div className="min-h-screen bg-gray-50 font-sans text-sm text-gray-900 antialiased">
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-72 flex-col justify-between border-r border-gray-100 bg-white px-4 py-6 lg:flex">
      <div className="flex flex-col gap-8">
        <a href="#/calendar-dashboard" className="flex items-center gap-3 rounded-lg px-2 focus-visible:outline-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-gray-950 text-white"><Icon name="compass" size={23} /></span>
          <span><strong className="text-base tracking-tight">StudyCompass</strong><span className="mt-1 block text-[10px] tracking-[0.2em] text-gray-500">ACADEMIC OS</span></span>
        </a>
        <a href="#/syllabus-upload" className={`${actionClass} bg-gray-950 text-white hover:bg-gray-800`}><Icon name="plus" size={18} />Add syllabus</a>
        <WorkspaceNavigation current="settings" />
      </div>
      <div className="flex items-center gap-3 rounded-xl bg-gray-50 p-3">
        <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gray-200 font-semibold">{initials}</span>
        <div className="min-w-0"><p className="truncate font-medium">{user.username}</p><p className="mt-0.5 text-xs text-gray-500">Signed-in account</p></div>
      </div>
    </aside>

    <div className="lg:pl-72">
      <header className="sticky top-0 z-20 flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-gray-200 bg-white/95 px-4 py-3 backdrop-blur-xl md:px-8">
        <div className="flex items-center gap-2 text-gray-500"><Icon name="settings" size={18} /><span>Workspace settings</span></div>
        <SessionControls />
      </header>
      <WorkspaceNavigation current="settings" mobile />

      <main className="mx-auto max-w-[1400px] px-4 py-8 md:px-8 md:py-10">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div><p className="mb-2 text-xs font-medium uppercase tracking-[0.18em] text-gray-500">Make room for your best work</p>
            <h1 id="settings-heading" tabIndex={-1} className="text-3xl font-bold tracking-tight md:text-4xl">Settings</h1>
            <p className="mt-3 max-w-xl text-base leading-6 text-gray-600">Manage your account and study preferences, all in one place.</p></div>
          <span className="rounded-full border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-600">Local demo build</span>
        </div>

        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
          <div className="flex min-w-0 flex-col gap-6 xl:col-span-7">
            <Section id="settings-account-heading" title="Account" description="Your details follow you across StudyCompass." icon="book">
              <div className="mb-6 flex items-center gap-4 rounded-xl bg-gray-50 p-4">
                <span aria-hidden="true" className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gray-900 text-lg font-semibold text-white">{initials}</span>
                <div className="min-w-0"><p className="break-all text-lg font-semibold">{user.username}</p><p className="mt-1 break-all text-sm text-gray-500">{user.email}</p></div>
              </div>
              {loading && <p className="mb-4 text-gray-600" role="status">Loading your saved profile…</p>}
              <form onSubmit={save} noValidate aria-busy={loading || saving}>
                <fieldset disabled={loading || busy || saving || needsReload || !profile}>
                  <legend className="sr-only">Edit account details</legend>
                  <div className="grid gap-5 sm:grid-cols-2">
                    <div><label htmlFor="settings-username" className="font-medium">Username</label>
                      <input id="settings-username" name="username" autoComplete="username" spellCheck={false} value={values.username} maxLength={50}
                        aria-invalid={Boolean(errors.username)} aria-describedby="settings-username-help" onChange={event => change('username', event.target.value)} className={inputClass} />
                      <p id="settings-username-help" className={`mt-2 text-xs leading-5 ${errors.username ? 'text-red-700' : 'text-gray-500'}`}>{errors.username || '3–50 characters. Letters, numbers, underscores, dots, or hyphens.'}</p>
                    </div>
                    <div><label htmlFor="settings-email" className="font-medium">Email address</label>
                      <input id="settings-email" name="email" type="email" autoComplete="email" spellCheck={false} value={values.email} maxLength={255}
                        aria-invalid={Boolean(errors.email)} aria-describedby="settings-email-help" onChange={event => change('email', event.target.value)} className={inputClass} />
                      <p id="settings-email-help" className={`mt-2 text-xs leading-5 ${errors.email ? 'text-red-700' : 'text-gray-500'}`}>{errors.email || 'You can use this email to sign in.'}</p>
                    </div>
                  </div>
                  <div className="mt-5 flex flex-wrap items-center gap-3">
                    <button type="submit" disabled={!dirty} className={`${actionClass} bg-gray-950 text-white hover:bg-gray-800`}>{saving ? 'Saving profile…' : 'Save profile'}</button>
                    {dirty && <button type="button" className={`${actionClass} border border-gray-200 bg-white hover:bg-gray-50`} onClick={() => {
                      setValues({ username: profile.username, email: profile.email }); setErrors({}); setError(''); setMessage('')
                    }}>Cancel edits</button>}
                    {!dirty && profile && !loading && <span className="flex items-center gap-1.5 text-xs text-gray-500"><Icon name="check" size={14} />Saved to your account</span>}
                  </div>
                </fieldset>
                {message && <p className="mt-4 rounded-lg border border-green-200 bg-green-50 p-3 text-sm leading-5 text-green-900" role="status">{message}</p>}
                {error && <p className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm leading-5 text-red-800" role="alert">{error}</p>}
                {needsReload && <button type="button" disabled={loading || busy || saving} className={`${actionClass} mt-3 border border-gray-300 bg-white hover:bg-gray-50`} onClick={() => {
                  setLoading(true); setMessage(''); setRetry(current => current + 1)
                }}>Reload saved profile</button>}
              </form>
              <p className="mt-5 border-t border-gray-100 pt-4 text-xs leading-5 text-gray-500">Password changes and two-factor authentication controls are coming in a future release.</p>
            </Section>

            <Section id="settings-study-heading" title="Study preferences" description="Give your schedule room to breathe." icon="clock">
              <dl className="rounded-xl border border-gray-200 p-4"><dt className="text-xs font-medium uppercase tracking-wider text-gray-500">{availabilityError ? 'Last loaded time zone' : 'Saved time zone'}</dt>
                <dd className="mt-2 break-all text-base font-semibold">{timeZone}</dd></dl>
              {availabilityLoading && <p className="mt-3 text-sm text-gray-600" role="status">Refreshing your study preferences…</p>}
              {availabilityError && <p className="mt-3 text-sm text-red-700" role="alert">Your availability could not be refreshed. Open Study Availability to reload your saved preferences.</p>}
              <div className="mt-4 space-y-3 text-sm leading-6 text-gray-600">
                <p><strong className="font-medium text-gray-900">Blocked time</strong> keeps class, work, and personal commitments out of your study plan.</p>
                <p><strong className="font-medium text-gray-900">Transition buffers</strong> add 0, 15, 30, or 60 minutes before and after each commitment.</p>
              </div>
              <a href="#/onboarding-study-availability" className={`${actionClass} mt-5 border border-gray-300 bg-white hover:bg-gray-50`}>Edit availability<Icon name="right" size={16} /></a>
              <p className="mt-3 text-xs leading-5 text-gray-500">Existing study sessions stay where they are when you edit availability. Review a new plan to reschedule them.</p>
            </Section>

            <Section id="settings-help-heading" title="Help & About" description="A little direction for your next study session." icon="compass">
              <ol className="space-y-4">
                {[
                  ['onboarding-study-availability', 'Set your availability', 'Block commitments and leave time between activities.'],
                  ['syllabus-upload', 'Review your syllabus', 'Enter or review course details and confirm your deadlines.'],
                  ['study-plan', 'Build your study plan', 'Generate a preview, review the sessions, and approve your plan.'],
                ].map(([route, title, detail], index) => <li key={route} className="flex gap-3">
                  <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gray-100 text-xs font-medium text-gray-600">{index + 1}</span>
                  <div><a href={`#/${route}`} className="font-medium underline decoration-gray-300 underline-offset-4 hover:decoration-gray-900 focus-visible:outline-2">{title}</a><p className="mt-1 text-sm leading-5 text-gray-500">{detail}</p></div>
                </li>)}
              </ol>
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-4 text-xs text-gray-500"><span>StudyCompass · Local demo build</span><a href={repository} target="_blank" rel="noopener noreferrer" className="font-medium text-gray-700 underline underline-offset-4 focus-visible:outline-2">View project on GitHub</a></div>
            </Section>
          </div>

          <div className="flex min-w-0 flex-col gap-6 xl:col-span-5">
            <Section id="settings-appearance-heading" title="Appearance" description="A calm workspace for focused study." icon="settings">
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border-2 border-gray-900 bg-white p-3"><div aria-hidden="true" className="mb-3 flex h-12 gap-1 rounded-md border border-gray-200 bg-gray-50 p-1.5"><span className="w-1/4 rounded-sm bg-gray-200" /><span className="flex-1 rounded-sm border border-gray-200 bg-white" /></div><p className="text-sm font-medium">Light</p><p className="mt-1 flex items-center gap-1 text-xs text-gray-500"><Icon name="check" size={12} />Current</p></div>
                {['Dark', 'System'].map(theme => <button key={theme} type="button" disabled aria-label={`${theme} theme, coming soon`} className="cursor-not-allowed rounded-xl border border-gray-200 bg-gray-50 p-3 text-left">
                  <span aria-hidden="true" className={`mb-3 block h-12 rounded-md border border-gray-300 ${theme === 'Dark' ? 'bg-gray-800' : 'bg-linear-to-r from-white from-50% to-gray-800 to-50%'}`} />
                  <span className="block text-sm font-medium text-gray-500">{theme}</span><span className="mt-1 block text-xs text-gray-500">Coming soon</span>
                </button>)}
              </div>
              <p className="mt-4 text-xs leading-5 text-gray-500">Light is the current app theme. Theme switching and custom backgrounds will be available in a future release.</p>
            </Section>

            <Section id="settings-notifications-heading" title="Notifications" description="Stay ahead of the work that matters." icon="clock" future>
              <div className="divide-y divide-gray-100">
                {[
                  ['Assignment deadlines', 'A heads-up before your coursework is due.'],
                  ['Study sessions', 'A reminder before a scheduled study block.'],
                  ['Daily overview', 'A quick look at the day’s assignments and sessions.'],
                ].map(([label, detail]) => <div key={label} className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
                  <div><p className="text-sm font-medium">{label}</p><p className="mt-1 text-xs leading-5 text-gray-500">{detail}</p></div>
                  <button type="button" role="switch" aria-checked={false} aria-label={`${label}, coming soon`} disabled className="mt-1 flex h-6 w-10 shrink-0 cursor-not-allowed items-center rounded-full bg-gray-200 p-1"><span aria-hidden="true" className="h-4 w-4 rounded-full bg-white shadow-sm" /></button>
                </div>)}
              </div>
              <p className="mt-4 rounded-lg bg-gray-50 p-3 text-xs leading-5 text-gray-600">Reminders are not sent in this build. Your deadlines and study sessions are available on the calendar.</p>
            </Section>

            <Section id="settings-integrations-heading" title="Calendar integrations" description="Your study schedule, alongside everything else." icon="calendar" future>
              <div className="space-y-3">{['Google Calendar', 'Outlook Calendar', 'Apple Calendar'].map(provider => <div key={provider} className="flex items-center gap-3 rounded-xl border border-gray-200 p-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-500"><Icon name="calendar" size={18} /></span>
                <div className="min-w-0 flex-1"><p className="text-sm font-medium">{provider}</p><p className="mt-1 text-xs text-gray-500">Not connected · Coming soon</p></div>
              </div>)}</div>
              <p className="mt-4 text-xs leading-5 text-gray-500">External calendar sync is planned for a future release. Approved study plans are saved to your StudyCompass calendar.</p>
            </Section>
          </div>
        </div>
      </main>
    </div>
  </div>
}

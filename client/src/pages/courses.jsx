import { useEffect, useState } from 'react'
import SessionControls from '../components/auth/SessionControls.jsx'
import { useSession } from '../components/auth/SessionContext.jsx'
import WorkspaceNavigation from '../components/navigation/WorkspaceNavigation.jsx'
import { eventTimeLabel, formatDate, fromDateKey } from '../utils/calendar.js'

const Icon = ({ children }) => <span aria-hidden="true" className="material-symbols-outlined">{children}</span>
const orderDeadlines = (a, b) => (a.date + ' ' + a.start).localeCompare(b.date + ' ' + b.start)

function CourseCard({ course, events, onView, timeZone, onAddAssignment, onEditAssignment, busy }) {
  const completed = events.filter(event => event.completed).length
  const open = events.filter(event => !event.completed).sort(orderDeadlines)
  const progress = events.length ? Math.round(completed / events.length * 100) : 0
  return <article className="flex flex-col justify-between rounded-xl bg-white p-6 shadow-sm">
    <div className="flex flex-col gap-4">
      <div><span className="font-mono text-xs uppercase text-gray-500">{[course.code, course.semester].filter(Boolean).join(' · ') || 'Course'}</span>
        <h2 className="mt-1 text-xl font-semibold tracking-tight text-gray-900">{course.name}</h2></div>
      <div className="rounded-lg bg-gray-50 p-3 text-sm text-gray-600">
        <div className="flex items-center gap-2"><Icon>person</Icon>{course.teacher_name || 'Instructor not supplied'}</div>
        {course.units != null && <p className="mt-2">{Number(course.units)} credits</p>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-gray-100 p-3 text-sm">
        <span className="font-semibold">{course.isSample ? 'Reviewed sample data' : 'Saved to your account'}</span><span>{events.length} deadlines</span>
      </div>
      <div className="flex flex-col gap-2"><h3 className="font-mono text-xs uppercase tracking-wider text-gray-500">Unfinished deadlines</h3>
        {open.slice(0, 3).map(event => <div key={event.id} className="rounded-lg bg-gray-50 p-3">
          <button type="button" className="text-left font-medium underline underline-offset-2 disabled:opacity-50" disabled={busy} onClick={() => onEditAssignment(event.assignmentId)} aria-label={`Edit ${event.title}`}>{event.title}</button>
          <p className="mt-1 text-xs text-gray-600">{formatDate(fromDateKey(event.date), { month: 'short', day: 'numeric', year: 'numeric' })} · {eventTimeLabel(event)}</p>
        </div>)}
        {!open.length && <p className="text-gray-600">{events.length ? 'All deadlines marked completed.' : 'No deadlines saved for this course.'}</p>}
      </div>
      <details className="rounded-lg border border-gray-200 p-3"><summary className="cursor-pointer font-medium">All assignments ({events.length})</summary>
        <p className="mt-2 text-xs text-gray-600">Open an assignment to edit, complete, reopen, or delete it.</p>
        {events.length ? <ul className="mt-3 max-h-80 space-y-2 overflow-y-auto">
          {[...events].sort((a, b) => Number(a.completed) - Number(b.completed) || orderDeadlines(a, b)).map(event => <li key={event.id}>
            <button type="button" className="w-full rounded-lg border border-gray-200 p-3 text-left hover:bg-gray-50 focus-visible:outline-2 disabled:opacity-50" disabled={busy} onClick={() => onEditAssignment(event.assignmentId)}>
              <span className="block font-medium">{event.title}</span><span className="block text-xs text-gray-600">{event.date} · {eventTimeLabel(event)} · {event.completed ? 'Completed' : 'Unfinished'}</span>
            </button></li>)}
        </ul> : <p className="mt-2 text-gray-600">No assignments yet. Add one below.</p>}
      </details>
      <div className="rounded-lg bg-gray-50 p-3"><div className="flex justify-between gap-2 text-xs text-gray-600"><span>Completed assignments</span><span>{completed} / {events.length}</span></div>
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-gray-200" role="progressbar" aria-label={course.name + ' completed assignments'} aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}><div className="h-full bg-black" style={{ width: progress + '%' }} /></div>
      </div>
      <details className="rounded-lg border border-gray-200 p-3"><summary className="cursor-pointer font-medium">Course details</summary>
        <p className="mt-3 text-gray-600">Schedule time zone: {timeZone}</p>
        {(course.schedules || []).length ? <ul className="mt-2 space-y-1">{course.schedules.map(slot => <li key={slot.id}>{slot.day_of_week}: {slot.start_time.slice(0, 5)}–{slot.end_time.slice(0, 5)}</li>)}</ul> : <p className="mt-2 text-gray-600">No class meeting times saved.</p>}
        <p className="mt-2 text-gray-600">{Number(course.study_sessions_this_week || 0)} saved study sessions this week · {Number(course.study_hours_this_week || 0)} hours</p>
      </details>
    </div>
    <div className="mt-6 flex flex-wrap gap-2"><button type="button" className="rounded-lg bg-black px-4 py-3 font-medium text-white hover:bg-gray-800 disabled:opacity-50" disabled={busy} onClick={() => onAddAssignment(course.id)}>Add assignment</button>
      <button type="button" className="rounded-lg border border-gray-300 px-4 py-3 font-medium hover:bg-gray-100" onClick={() => onView(course)}>View on calendar</button></div>
  </article>
}

export default function Courses({ courses = [], events = [], loading, error, onReload, onViewCourse, timeZone, onAddAssignment, onEditAssignment, assignmentBusy = false, message = '' }) {
  const { user } = useSession()
  const initials = [...user.username].slice(0, 2).join('').toUpperCase()
  const [activeTab, setActiveTab] = useState('all')
  const [filter, setFilter] = useState('')
  useEffect(() => {
    document.title = 'StudyCompass | My courses'
    document.getElementById('courses-heading')?.focus()
  }, [])
  const byCourse = new Map(courses.map(course => [course.id, events.filter(event => event.courseId === course.id)]))
  const hasOpen = course => byCourse.get(course.id).some(event => !event.completed)
  const finished = course => byCourse.get(course.id).length > 0 && !hasOpen(course)
  const tabs = [{ id: 'all', label: 'All courses', count: courses.length },
    { id: 'open', label: 'Unfinished work', count: courses.filter(hasOpen).length },
    { id: 'completed', label: 'All work completed', count: courses.filter(finished).length }]
  const visible = courses.filter(course => [course.name, course.code, course.teacher_name, course.semester].filter(Boolean).join(' ').toLowerCase().includes(filter.toLowerCase())
    && (activeTab === 'all' || (activeTab === 'open' ? hasOpen(course) : finished(course))))

  return <div className="min-h-screen bg-gray-50 font-sans text-sm text-gray-900 antialiased">
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-72 flex-col justify-between bg-white px-4 py-6 shadow-sm lg:flex">
      <div className="flex flex-col gap-8">
        <div className="flex items-center gap-3 px-2"><div className="flex h-9 w-9 items-center justify-center rounded-lg bg-black text-white"><Icon>explore</Icon></div><div><strong>StudyCompass</strong><div className="mt-1 font-mono text-[10px] tracking-widest text-gray-500">ACADEMIC OS</div></div></div>
        <a href="#/syllabus-upload" className="flex items-center justify-center gap-2 rounded-lg bg-black px-4 py-3 font-medium text-white"><Icon>add</Icon>Add syllabus</a>
        <WorkspaceNavigation current="courses" />
      </div>
      <div className="flex items-center gap-3 rounded-xl bg-gray-50 p-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gray-200 font-semibold">{initials}</span><div><p className="break-all font-medium">{user.username}</p><p className="text-xs text-gray-500">Signed-in account</p></div></div>
    </aside>
    <div className="lg:pl-72">
      <header className="sticky top-0 z-20 flex min-h-16 flex-wrap items-center justify-between gap-4 border-b border-gray-200 bg-white/90 px-4 py-3 backdrop-blur-xl md:px-8">
        <label className="min-w-[180px] max-w-lg flex-1"><span className="sr-only">Search courses</span><input type="search" value={filter} onChange={event => setFilter(event.target.value)} className="h-10 w-full rounded-lg border border-gray-200 bg-white px-4" placeholder="Search courses, instructors, semesters…" /></label>
        <SessionControls />
      </header>
      <WorkspaceNavigation current="courses" mobile />
      <main className="mx-auto max-w-[1600px] px-4 py-8 md:px-8" aria-busy={loading}>
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4"><div><p className="mb-2 text-xs uppercase tracking-widest text-gray-500">Saved coursework</p><h1 id="courses-heading" tabIndex={-1} className="text-3xl font-bold md:text-4xl">My Courses</h1></div>
          <div className="flex flex-wrap gap-2"><button type="button" disabled={loading || assignmentBusy} onClick={onReload} className="rounded-lg bg-white px-4 py-3 font-medium shadow-sm">Refresh courses</button><a href="#/syllabus-upload" className="rounded-lg bg-black px-4 py-3 font-medium text-white">Add course / syllabus</a></div>
        </div>
        {message && <p className="mb-4 rounded-lg border border-gray-200 bg-white p-4" role="status">{message}</p>}
        {loading ? <p className="rounded-xl bg-white p-6" role="status">Loading saved courses…</p> : error ? <div className="rounded-xl bg-white p-6" role="alert"><p>{error}</p><button type="button" onClick={onReload} className="mt-4 rounded-lg bg-black px-4 py-2 text-white">Reload saved coursework</button></div> : <>
          <section aria-label="Course totals" className="mb-6 grid gap-3 rounded-xl bg-white p-4 shadow-sm sm:grid-cols-3">
            {[['Courses', courses.length], ['Unfinished assignments', events.filter(event => !event.completed).length], ['Completed assignments', events.filter(event => event.completed).length]].map(([label, value]) => <div key={label} className="rounded-lg bg-gray-50 p-4"><p className="text-xs uppercase tracking-wider text-gray-500">{label}</p><p className="mt-2 text-2xl font-bold">{value}</p></div>)}
          </section>
          <div className="mb-6 flex max-w-full gap-1 overflow-x-auto rounded-xl bg-white p-1 shadow-sm" aria-label="Filter courses">{tabs.map(tab => <button type="button" key={tab.id} aria-pressed={activeTab === tab.id} onClick={() => setActiveTab(tab.id)} className={'whitespace-nowrap rounded-lg px-4 py-2 font-medium ' + (activeTab === tab.id ? 'bg-black text-white' : 'text-gray-600 hover:bg-gray-100')}>{tab.label} ({tab.count})</button>)}</div>
          {visible.length ? <section className="grid gap-6 pb-8 md:grid-cols-2 xl:grid-cols-3">{visible.map(course => <CourseCard key={course.id} course={course} events={byCourse.get(course.id)} onView={onViewCourse} timeZone={timeZone}
            onAddAssignment={onAddAssignment} onEditAssignment={onEditAssignment} busy={assignmentBusy} />)}</section>
            : <p className="mb-8 rounded-xl bg-white p-6" role="status">{courses.length ? 'No courses match these filters.' : 'No courses saved yet. Review a syllabus to add your first course.'}</p>}
          <section className="rounded-xl bg-white p-6 shadow-sm"><h2 className="text-xl font-semibold">Syllabus review</h2><p className="mt-2 max-w-2xl leading-6 text-gray-600">Choose a PDF, PNG, or JPG, enter your course details and deadlines, and approve them to save to your account. Automatic extraction is not connected.</p><a href="#/syllabus-upload" className="mt-5 inline-block rounded-lg bg-black px-4 py-3 font-medium text-white">Open syllabus review</a></section>
        </>}
      </main>
    </div>
  </div>
}

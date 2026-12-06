import { addCivilDays, localDateTime, localTimeToIso } from './availabilityApi.js'
import { timeToMinutes } from './calendar.js'

export const defaultPlanOptions = { days: 14, day_start: '08:00', day_end: '22:00', max_session_minutes: 120, replace: false }
export function validatePlanOptions(options) {
  if (!Number.isInteger(Number(options.days)) || options.days < 1 || options.days > 28) return 'Choose between 1 and 28 days.'
  const clock = /^([01]\d|2[0-3]):[0-5]\d$/
  if (!clock.test(options.day_start) || !clock.test(options.day_end) || options.day_start >= options.day_end) return 'Choose a daily study end time after its start time.'
  if (!Number.isInteger(Number(options.max_session_minutes)) || options.max_session_minutes < 30 || options.max_session_minutes > 240) return 'Choose a maximum session length between 30 and 240 minutes.'
  return ''
}
export function estimateValue(value) {
  if (value === '' || value === null) return null
  const hours = Number(value)
  if (!Number.isFinite(hours) || hours < 0 || hours > 99.99 || Math.abs(hours * 100 - Math.round(hours * 100)) > 0.00001) throw new Error('Enter 0–99.99 hours with at most two decimal places, or leave blank for the 2-hour default.')
  return hours
}

export function sessionsToEvents(sessions, courses, timeZone) {
  if (!Array.isArray(sessions)) throw new Error('The server returned invalid study sessions. Reload the calendar.')
  const byCourse = new Map(courses.map(course => [course.id, course]))
  const seen = new Set(), events = []
  for (const session of sessions) {
    const startMs = Date.parse(session.start_time), endMs = Date.parse(session.end_time)
    if (!Number.isSafeInteger(session.id) || session.id < 1 || seen.has(session.id) || typeof session.title !== 'string'
      || !Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs || endMs - startMs > 366 * 86400000
      || (session.course_id != null && !byCourse.has(session.course_id))) throw new Error('A saved study session could not be displayed. Reload the calendar; its saved record has not been changed.')
    seen.add(session.id)
    const start = localDateTime(startMs, timeZone), end = localDateTime(endMs, timeZone)
    const course = byCourse.get(session.course_id)
    for (let date = start.date; date <= end.date; date = addCivilDays(date, 1)) {
      if (date === end.date && end.time === '00:00' && end.seconds === 0) break
      const segmentStart = date === start.date ? startMs : Date.parse(localTimeToIso(date, '00:00', timeZone))
      const segmentEnd = date === end.date ? endMs : Date.parse(localTimeToIso(addCivilDays(date, 1), '00:00', timeZone))
      const from = date === start.date ? start.time : '00:00', to = date === end.date ? end.time : '24:00'
      const durationMinutes = (segmentEnd - segmentStart) / 60000
      // A fall-back clock change can make end <= start on the clock. Preserve
      // the real labels and elapsed duration; give the grid a positive height.
      const visualEnd = Math.min(1440, timeToMinutes(from) + durationMinutes)
      const layoutEnd = timeToMinutes(to) <= timeToMinutes(from) ? `${String(Math.floor(visualEnd / 60)).padStart(2, '0')}:${String(Math.round(visualEnd % 60)).padStart(2, '0')}` : to
      events.push({ id: `session:${session.id}:${date}`, sessionId: session.id, courseId: session.course_id, assignmentId: session.assignment_id,
        title: session.title, type: 'study', date, start: from, end: to, layoutEnd, durationMinutes,
        sessionStart: session.start_time, sessionEnd: session.end_time,
        course: course ? [course.code, course.name, course.semester].filter(Boolean).join(' · ') : 'Personal study',
        completed: session.completed === true, source: session.source,
        description: session.source === 'auto-generated' ? 'Saved study-plan session.' : 'Saved study session.' })
    }
  }
  return events
}

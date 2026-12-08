import { localDateTime, localTimeToIso } from './timezone.js'
import { estimateValue } from './studyPlan.js'

export const validAssignmentId = value => Number.isSafeInteger(value) && value > 0 && value <= 2147483647

export function assignmentSnapshot(row) {
  return { course_id: row.course_id, title: row.title, description: row.description ?? null,
    due_date: new Date(row.due_date).toISOString(), completed: row.completed === true,
    estimated_hours: row.estimated_hours == null ? null : Number(row.estimated_hours) }
}

export function assignmentValues(assignment, timeZone, courseId = '') {
  const due = assignment ? localDateTime(assignment.due_date, timeZone) : { date: '', time: '' }
  return { courseId: String(assignment?.course_id ?? courseId), title: assignment?.title ?? '',
    description: assignment?.description ?? '', estimatedHours: assignment?.estimated_hours == null ? '' : String(assignment.estimated_hours),
    dueDate: due.date, dueTime: due.time, changeDeadline: !assignment }
}

// Existing date-only syllabus deadlines stay untouched when editing other
// fields. New/replacement deadlines need an explicit date and time in the account zone.
export function assignmentInput(values, original, timeZone) {
  const errors = {}, payload = {}
  const courseId = Number(values.courseId)
  if (!validAssignmentId(courseId)) errors.courseId = 'Choose a saved course.'
  if (original && courseId !== original.course_id) errors.courseId = 'Keep this assignment in its current course.'
  const title = typeof values.title === 'string' ? values.title.trim() : ''
  if (!title || title.length > 255) errors.title = 'Enter a title of 1–255 characters.'
  if (typeof values.description !== 'string' || values.description.length > 10000) errors.description = 'Use 10,000 characters or fewer.'
  let hours
  try { hours = estimateValue(values.estimatedHours) } catch (error) { errors.estimatedHours = error.message }
  const description = typeof values.description === 'string' ? values.description.trim() || null : null
  if (!original) payload.course_id = courseId
  if (!original || title !== original.title) payload.title = title
  if (!original || description !== (original.description ?? null)) payload.description = description
  if (!original || hours !== (original.estimated_hours ?? null)) payload.estimated_hours = hours
  if (!original || values.changeDeadline) {
    const date = values.dueDate, time = values.dueTime
    const ms = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(`${date}T00:00:00Z`) : NaN
    if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== date) errors.dueDate = 'Choose a real due date.'
    if (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) errors.dueTime = 'Enter the due time.'
    if (!errors.dueDate && !errors.dueTime) {
      try {
        const due = localTimeToIso(date, time, timeZone)
        if (!original || Date.parse(due) !== Date.parse(original.due_date)) payload.due_date = due
      } catch (error) { errors.dueTime = error.message }
    }
  }
  return { errors, payload }
}

export function futureGeneratedSessions(sessions, assignmentId, now = Date.now()) {
  return sessions.filter(session => session.assignment_id === assignmentId && session.source === 'auto-generated'
    && session.completed === false && Date.parse(session.start_time) > now)
}

export function assignmentSessionIssues(sessions, assignments, now = Date.now()) {
  const byId = new Map(assignments.map(a => [a.id, a]))
  return sessions.flatMap(session => {
    const assignment = byId.get(session.assignment_id)
    if (!assignment || session.completed || Date.parse(session.end_time) <= now) return []
    const reason = assignment.completed ? 'This assignment is already completed.'
      : Date.parse(session.end_time) > Date.parse(assignment.due_date) ? 'This session ends after the assignment deadline.' : ''
    return reason ? [{ sessionId: session.id, assignmentId: assignment.id, reason }] : []
  })
}

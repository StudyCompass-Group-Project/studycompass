import { localDateTime } from './availabilityApi.js'
import { validateSyllabusReview } from './syllabus.js'
import { sessionsToEvents } from './studyPlan.js'
import { assignmentSessionIssues } from './assignments.js'

export const courseLabel = course => [course.code, course.name, course.semester].filter(Boolean).join(' · ')
const validId = value => Number.isSafeInteger(value) && value > 0

export function courseworkFromApi({ courses, assignments, syllabi, sessions = [] }, timeZone) {
  if (![courses, assignments, syllabi].every(Array.isArray)) throw new Error('The server returned invalid coursework. Reload before continuing.')
  const courseById = new Map()
  for (const course of courses) {
    if (!validId(course?.id) || typeof course.name !== 'string' || courseById.has(course.id)) throw new Error('A saved course could not be loaded.')
    courseById.set(course.id, course)
  }
  const assignmentById = new Map()
  for (const item of assignments) {
    if (!validId(item?.id) || !courseById.has(item.course_id) || typeof item.title !== 'string'
      || !Number.isFinite(Date.parse(item.due_date)) || assignmentById.has(item.id)) throw new Error('Saved assignments changed or could not be loaded. Reload coursework.')
    assignmentById.set(item.id, item)
  }
  const records = [], pending = [], detailsByAssignment = new Map()
  for (const syllabus of syllabi) {
    if (!validId(syllabus?.id) || !['pending', 'applied'].includes(syllabus.status)) throw new Error('A saved syllabus could not be loaded.')
    const meta = syllabus.parsed
    if (meta?.source !== 'manual') continue // Existing AI records still appear through courses/assignments.
    if (Object.keys(validateSyllabusReview(meta.review)).length) throw new Error(`Saved review ${syllabus.id} could not be loaded. Its database record has not been changed.`)
    if (syllabus.status === 'pending') {
      pending.push({ ...meta.review, syllabusId: syllabus.id, reviewTimeZone: meta.review_timezone })
      continue
    }
    const course = courseById.get(syllabus.course_id)
    if (!course) continue // Its course may have been deleted through another client.
    if (!Array.isArray(meta.applied_assignment_links)) throw new Error(`Saved review ${syllabus.id} is missing its assignment links.`)
    const deadlines = []
    for (const link of meta.applied_assignment_links) {
      const assignment = assignmentById.get(link.assignment_id)
      const reviewed = meta.review.deadlines.find(item => item.id === link.deadline_id)
      if (!assignment) continue // A deliberate assignment deletion must stay deleted.
      if (!reviewed) throw new Error(`Saved review ${syllabus.id} has invalid assignment links.`)
      if (assignment.course_id !== course.id) continue // Another client may deliberately move it to another owned course.
      const sameDue = Date.parse(assignment.due_date) === Date.parse(link.due_date)
      const local = localDateTime(assignment.due_date, timeZone)
      const deadline = { ...reviewed, title: assignment.title, date: sameDue && !reviewed.time ? reviewed.date : local.date,
        time: sameDue && !reviewed.time ? '' : local.time,
        planningTime: sameDue && !reviewed.time ? local.time : '',
      }
      deadlines.push(deadline)
      detailsByAssignment.set(assignment.id, { deadline, source: meta.review.source.name, isSample: meta.review.isSample,
        topics: meta.review.course.topics, notes: meta.review.course.notes })
    }
    records.push({ ...meta.review, id: String(syllabus.id), draftId: meta.review.id, courseId: course.id,
      course: { ...meta.review.course, name: course.name, code: course.code || '', instructor: course.teacher_name || '', term: course.semester || '' },
      deadlines, reviewedAt: syllabus.applied_at })
  }
  const events = assignments.map(item => {
    const course = courseById.get(item.course_id), info = detailsByAssignment.get(item.id)
    const local = localDateTime(item.due_date, timeZone)
    return { id: `assignment:${item.id}`, assignmentId: item.id, courseId: item.course_id,
      title: item.title, course: courseLabel(course), type: 'deadline', date: info?.deadline.date || local.date,
      start: info?.deadline.time === '' ? '' : local.time, completed: item.completed === true,
      isSample: info?.isSample === true,
      description: [item.description, info && `Source: ${info.source}`, info?.topics && `Course topics: ${info.topics}`, info?.notes,
        info?.deadline.planningTime && `Planning cutoff: ${local.date} ${local.time} (${timeZone}); syllabus due time not specified.`].filter(Boolean).join('\n'),
    }
  })
  const issues = new Map(assignmentSessionIssues(sessions, assignments).map(issue => [issue.sessionId, issue.reason]))
  return { courses: courses.map(course => ({ ...course, isSample: records.some(record => record.courseId === course.id && record.isSample) })), assignments, records, events, pending, syllabi,
    sessions, studyEvents: sessionsToEvents(sessions, courses, timeZone).map(event => ({ ...event, scheduleWarning: issues.get(event.sessionId) || '' })) }
}

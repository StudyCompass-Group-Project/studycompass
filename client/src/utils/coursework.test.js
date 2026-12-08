import test from 'node:test'
import assert from 'node:assert/strict'
import { createManualReview } from '../services/syllabusExtraction.js'
import { manualReviewPayload, validateSyllabusForSave, writeSyllabusState, readSyllabusState, emptySyllabusState } from './syllabus.js'
import { courseworkFromApi } from './coursework.js'

const zone = 'America/Los_Angeles'
const file = { name: 'course.pdf', type: 'application/pdf', size: 20, lastModified: 42 }
const review = () => ({ ...createManualReview(file, 'draft-one'),
  course: { name: 'Project Design', code: 'COMP 490', instructor: 'Instructor', term: 'Fall 2026', topics: 'Testing', notes: 'Team project' },
  deadlines: [{ id: 'project', title: 'Final presentation', kind: 'Project', topic: 'Testing', date: '2026-12-08', time: '', planningTime: '20:00', notes: 'Bring slides' }] })
const input = () => ({ courses: [{ id: 3, name: 'Project Design', code: 'COMP 490', semester: 'Fall 2026', teacher_name: 'Instructor' }],
  assignments: [{ id: 9, course_id: 3, title: 'Final presentation', due_date: '2026-12-09T04:00:00.000Z', completed: false }],
  syllabi: [{ id: 7, course_id: 3, status: 'applied', applied_at: '2026-12-02T16:00:00Z', parsed: { source: 'manual', manual_draft_id: 'draft-one', review_timezone: zone, review: review(),
    applied_assignment_links: [{ assignment_id: 9, deadline_id: 'project', due_date: '2026-12-09T04:00:00.000Z' }] } }] })

test('blank manual reviews have no invented details and incomplete edits survive tab refresh', () => {
  const draft = createManualReview(file, 'blank')
  assert.equal(draft.isSample, false)
  assert.equal(draft.course.name, '')
  assert.deepEqual(draft.deadlines, [])
  assert.ok(validateSyllabusForSave(draft, zone)['course.name'])
  let raw
  const storage = { setItem: (_key, value) => { raw = value }, getItem: () => raw }
  writeSyllabusState({ ...emptySyllabusState('UTC'), draft }, storage)
  assert.deepEqual(readSyllabusState(storage, 'UTC').draft, draft)
})

test('unknown due times need an explicit cutoff and remain distinct in the approved payload', () => {
  const draft = review()
  draft.deadlines[0].planningTime = ''
  assert.ok(validateSyllabusForSave(draft, zone)['deadlines.project.planningTime'])
  draft.deadlines[0].planningTime = '20:00'
  assert.deepEqual(validateSyllabusForSave(draft, zone), {})
  assert.equal(manualReviewPayload(draft).deadlines[0].time, '')
  draft.deadlines[0].time = '17:00'
  assert.equal(manualReviewPayload(draft).deadlines[0].planningTime, '')
})

test('approval rejects invalid dates, ambiguous/missing clock times, oversized fields, and duplicate deadlines', () => {
  for (const [date, time] of [['2026-03-08', '02:30'], ['2026-11-01', '01:30'], ['2026-02-30', '12:00']]) {
    const draft = review(); Object.assign(draft.deadlines[0], { date, time })
    assert.ok(Object.keys(validateSyllabusForSave(draft, zone)).length)
  }
  const draft = review()
  draft.course.code = 'x'.repeat(51)
  draft.deadlines.push({ ...draft.deadlines[0], id: 'duplicate', title: ' FINAL PRESENTATION ' })
  const errors = validateSyllabusForSave(draft, zone)
  assert.ok(errors['course.code']); assert.ok(errors['deadlines.duplicate.title'])
})

test('account coursework preserves date-only deadlines, review notes, and sample provenance', () => {
  const data = input(); data.syllabi[0].parsed.review.isSample = true
  const result = courseworkFromApi(data, zone)
  assert.equal(result.events[0].date, '2026-12-08')
  assert.equal(result.events[0].start, '')
  assert.match(result.events[0].description, /Planning cutoff: 2026-12-08 20:00/)
  assert.match(result.events[0].description, /Testing/)
  assert.equal(result.courses[0].isSample, true)
  assert.equal(result.records[0].course.notes, 'Team project')
  const elsewhere = courseworkFromApi(data, 'Asia/Tokyo')
  assert.equal(elsewhere.events[0].date, '2026-12-08', 'source date is not silently shifted by a changed account time zone')
  assert.match(elsewhere.events[0].description, /2026-12-09 13:00/)
})

test('current assignment edits, completion, and deletion take precedence over old review snapshots', () => {
  const data = input()
  Object.assign(data.assignments[0], { title: 'Changed title', completed: true, due_date: '2026-12-10T01:00:00Z' })
  const result = courseworkFromApi(data, zone)
  assert.equal(result.events[0].title, 'Changed title')
  assert.equal(result.events[0].completed, true)
  assert.equal(result.events[0].date, '2026-12-09')
  assert.equal(result.events[0].start, '17:00')
  data.assignments = []
  const deleted = courseworkFromApi(data, zone)
  assert.deepEqual(deleted.events, [])
  assert.deepEqual(deleted.records[0].deadlines, [])
})

test('pending reviews recover separately and never populate the calendar', () => {
  const data = input(); data.courses = []; data.assignments = []; data.syllabi[0].status = 'pending'; data.syllabi[0].course_id = null
  const result = courseworkFromApi(data, zone)
  assert.deepEqual(result.events, [])
  assert.deepEqual(result.records, [])
  assert.equal(result.pending[0].id, 'draft-one')
  assert.equal(result.pending[0].reviewTimeZone, zone)
})

test('an assignment moved by another client belongs only to its current course', () => {
  const data = input()
  data.courses.push({ id: 4, name: 'Networking', code: 'COMP 429' })
  data.assignments[0].course_id = 4
  const result = courseworkFromApi(data, zone)
  assert.equal(result.events.length, 1)
  assert.equal(result.events[0].courseId, 4)
  assert.match(result.events[0].course, /Networking/)
  assert.deepEqual(result.records[0].deadlines, [])
  assert.doesNotMatch(result.events[0].description, /course.pdf/)
})

test('existing non-manual assignments still render and malformed results do not become an empty schedule', () => {
  const data = input(); data.syllabi = []
  assert.equal(courseworkFromApi(data, zone).events[0].start, '20:00')
  assert.throws(() => courseworkFromApi({ ...data, assignments: {} }, zone), /invalid coursework/)
  data.assignments[0].course_id = 99
  assert.throws(() => courseworkFromApi(data, zone), /Saved assignments/)
})

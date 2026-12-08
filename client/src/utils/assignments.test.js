import test from 'node:test'
import assert from 'node:assert/strict'
import { assignmentValues, assignmentInput, assignmentSnapshot, futureGeneratedSessions, assignmentSessionIssues } from './assignments.js'

const zone = 'America/Los_Angeles'
const original = { id: 9, course_id: 3, title: 'Final', description: null, due_date: '2026-12-15T01:00:00Z', completed: false, estimated_hours: 2 }
const fresh = () => ({ ...assignmentValues(null, zone, 3), title: 'New assignment', dueDate: '2026-12-14', dueTime: '17:00' })

test('new assignments use an explicit account-zone deadline, saved course, and nullable estimate', () => {
  assert.deepEqual(assignmentInput(fresh(), null, zone), { errors: {}, payload: { course_id: 3, title: 'New assignment', description: null, estimated_hours: null, due_date: '2026-12-15T01:00:00.000Z' } })
  const summer = assignmentInput({ ...fresh(), dueDate: '2027-07-14', estimatedHours: '0' }, null, zone)
  assert.equal(summer.payload.due_date, '2027-07-15T00:00:00.000Z')
  assert.equal(summer.payload.estimated_hours, 0)
})

test('editing another field preserves the exact original deadline, status, and course', () => {
  const values = assignmentValues(original, zone)
  assert.equal(values.dueDate, '2026-12-14'); assert.equal(values.dueTime, '17:00')
  assert.equal(values.changeDeadline, false)
  assert.deepEqual(assignmentInput(values, original, zone), { errors: {}, payload: {} })
  assert.deepEqual(assignmentInput({ ...values, title: 'Changed title', estimatedHours: '1.5' }, original, zone).payload, { title: 'Changed title', estimated_hours: 1.5 })
  // Includes legacy date-only syllabus cutoffs and old timestamps with seconds.
  const withSeconds = { ...original, due_date: '2026-12-15T01:00:35Z' }
  assert.deepEqual(assignmentInput({ ...assignmentValues(withSeconds, zone), description: 'A note' }, withSeconds, zone).payload, { description: 'A note' })
})

test('changed deadlines round-trip and invalid dates or DST times cannot be silently normalized', () => {
  const values = { ...assignmentValues(original, zone), changeDeadline: true, dueDate: '2026-12-15', dueTime: '19:30' }
  assert.equal(assignmentInput(values, original, zone).payload.due_date, '2026-12-16T03:30:00.000Z')
  for (const [dueDate, dueTime, field] of [['2026-02-30', '12:00', 'dueDate'], ['2027-03-14', '02:30', 'dueTime'], ['2027-11-07', '01:30', 'dueTime'], ['2026-12-15', '', 'dueTime'], ['2026-12-15', '24:00', 'dueTime']]) {
    assert.ok(assignmentInput({ ...values, dueDate, dueTime }, original, zone).errors[field])
  }
})

test('validation rejects missing courses, oversized text, invalid estimates, and accidental course moves', () => {
  for (const [change, field] of [[{ courseId: '' }, 'courseId'], [{ title: ' ' }, 'title'], [{ title: 'x'.repeat(256) }, 'title'],
    [{ description: 'x'.repeat(10001) }, 'description'], [{ description: 42 }, 'description'], [{ estimatedHours: '-1' }, 'estimatedHours'], [{ estimatedHours: '1.234' }, 'estimatedHours']]) {
    assert.ok(assignmentInput({ ...fresh(), ...change }, null, zone).errors[field])
  }
  assert.ok(assignmentInput({ ...assignmentValues(original, zone), courseId: '4' }, original, zone).errors.courseId)
})

test('only upcoming unfinished generated sessions are offered for cleanup', () => {
  const now = Date.parse('2026-12-08T18:00:00Z')
  const base = { id: 1, assignment_id: 9, source: 'auto-generated', completed: false, start_time: '2026-12-08T19:00:00Z', end_time: '2026-12-08T20:00:00Z' }
  const sessions = [base, { ...base, id: 2, completed: true }, { ...base, id: 3, source: 'manual' }, { ...base, id: 4, start_time: '2026-12-08T17:30:00Z' }, { ...base, id: 5, assignment_id: 10 }, { ...base, id: 6, start_time: new Date(now).toISOString() }]
  assert.deepEqual(futureGeneratedSessions(sessions, 9, now).map(s => s.id), [1])
})

test('saved session warnings follow changed deadlines and completion without moving sessions', () => {
  const sessions = [{ id: 1, assignment_id: 9, completed: false, start_time: '2026-12-15T00:00:00Z', end_time: '2026-12-15T02:00:00Z' }]
  const before = structuredClone(sessions), now = Date.parse('2026-12-08T18:00:00Z')
  assert.match(assignmentSessionIssues(sessions, [original], now)[0].reason, /after the assignment deadline/)
  assert.match(assignmentSessionIssues(sessions, [{ ...original, completed: true }], now)[0].reason, /already completed/)
  assert.deepEqual(assignmentSessionIssues(sessions, [{ ...original, due_date: '2026-12-16T00:00:00Z' }], now), [])
  assert.deepEqual(assignmentSessionIssues([{ ...sessions[0], completed: true }], [original], now), [])
  assert.deepEqual(sessions, before)
})

test('stale-editor snapshots contain editable values only and normalize numeric hours and dates', () => {
  assert.deepEqual(assignmentSnapshot({ ...original, estimated_hours: '2.00', user_id: 17, extra: 'ignored' }), {
    course_id: 3, title: 'Final', description: null, due_date: '2026-12-15T01:00:00.000Z', completed: false, estimated_hours: 2,
  })
})

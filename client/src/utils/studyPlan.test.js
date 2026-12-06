import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultPlanOptions, estimateValue, sessionsToEvents, validatePlanOptions } from './studyPlan.js'
import { layoutTimedEvents, getTimeBounds } from './calendar.js'

const courses = [{ id: 3, name: 'Project Design', code: 'COMP 490', semester: 'Fall 2026' }]
const session = { id: 42, course_id: 3, assignment_id: 9, title: 'Prepare slides', completed: false, source: 'auto-generated',
  start_time: '2026-12-08T01:00:00Z', end_time: '2026-12-08T02:30:00Z' }
const zone = 'America/Los_Angeles'

test('planner settings validate the backend limits and estimates expose the default explicitly', () => {
  assert.equal(validatePlanOptions(defaultPlanOptions), '')
  for (const values of [{ days: 29 }, { days: '' }, { day_start: '22:00', day_end: '08:00' }, { max_session_minutes: 15 }]) assert.ok(validatePlanOptions({ ...defaultPlanOptions, ...values }))
  assert.equal(estimateValue(''), null); assert.equal(estimateValue('0'), 0); assert.equal(estimateValue('1.25'), 1.25)
  for (const value of ['abc', '-1', '100', '0.001']) assert.throws(() => estimateValue(value))
})

test('saved sessions use account time, stable identities and actual elapsed minutes', () => {
  const [event] = sessionsToEvents([session], courses, zone)
  assert.equal(event.id, 'session:42:2026-12-07'); assert.equal(event.sessionId, 42)
  assert.equal(event.start, '17:00'); assert.equal(event.end, '18:30'); assert.equal(event.durationMinutes, 90)
  assert.equal(event.course, 'COMP 490 · Project Design · Fall 2026'); assert.equal(event.type, 'study')
  assert.equal(sessionsToEvents([{ ...session, completed: true }], courses, zone)[0].completed, true)
})

test('overnight sessions split at account midnight without double-counting duration or creating an empty segment', () => {
  const overnight = { ...session, start_time: '2026-12-08T07:00:00Z', end_time: '2026-12-08T10:00:00Z' }
  const events = sessionsToEvents([overnight], courses, zone)
  assert.equal(events.length, 2); assert.equal(events[0].end, '24:00'); assert.equal(events[1].start, '00:00')
  assert.equal(events.reduce((sum, e) => sum + e.durationMinutes, 0), 180)
  assert.equal(new Set(events.map(e => e.sessionId)).size, 1)
  assert.equal(sessionsToEvents([{ ...overnight, end_time: '2026-12-08T08:00:00Z' }], courses, zone).length, 1)
})

test('clock-change sessions retain their exact times and get a visible calendar interval', () => {
  const [event] = sessionsToEvents([{ ...session, start_time: '2027-11-07T08:45:00Z', end_time: '2027-11-07T09:15:00Z' }], courses, zone)
  assert.equal(event.start, '01:45'); assert.equal(event.end, '01:15'); assert.equal(event.durationMinutes, 30)
  assert.equal(event.layoutEnd, '02:15'); assert.ok(layoutTimedEvents([event])[0].end > layoutTimedEvents([event])[0].start)
  assert.equal(getTimeBounds([event]).start, 1)
})

test('malformed sessions do not masquerade as an empty plan; orphaned personal sessions can display', () => {
  for (const bad of [{ ...session, end_time: session.start_time }, { ...session, course_id: 99 }, { ...session, id: '42' }]) assert.throws(() => sessionsToEvents([bad], courses, zone))
  assert.throws(() => sessionsToEvents({}, courses, zone)); assert.throws(() => sessionsToEvents([session, session], courses, zone))
  assert.equal(sessionsToEvents([{ ...session, course_id: null, assignment_id: null }], courses, zone)[0].course, 'Personal study')
})

import test from 'node:test';
import assert from 'node:assert/strict';
import { planningContext, checkProposals, planOptions, signPreview, readPreview } from '../services/studyPlanner.js';

const now = new Date('2026-12-07T16:00:00Z'); // Monday, 08:00 Los Angeles
const opts = planOptions({ days: 3, day_start: '08:00', day_end: '18:00', replace: true });
const state = () => ({ timezone: 'America/Los_Angeles', courses: [{ id: 1, name: 'Testing' }],
  assignments: [{ id: 1, course_id: 1, title: 'Upcoming', due_date: '2026-12-09T01:00:00Z', completed: false, estimated_hours: null },
    { id: 2, course_id: 1, title: 'Overdue', due_date: '2026-12-06T01:00:00Z', completed: false, estimated_hours: 2 },
    { id: 3, course_id: 1, title: 'Later', due_date: '2027-01-09T01:00:00Z', completed: false, estimated_hours: 2 }],
  blocks: [{ id: 1, name: 'Job', start_time: '2026-12-07T17:00:00Z', end_time: '2026-12-07T18:00:00Z', is_recurring: true, recurrence_rule: 'FREQ=WEEKLY;BYDAY=MO' }],
  classes: [{ id: 1, course_id: 1, day_of_week: 'Monday', start_time: '10:00:00', end_time: '11:00:00' }],
  sessions: [
    { id: 1, assignment_id: null, start_time: '2026-12-07T19:00:00Z', end_time: '2026-12-07T20:00:00Z', completed: false, source: 'manual' },
    { id: 2, assignment_id: 1, start_time: '2026-12-07T20:00:00Z', end_time: '2026-12-07T21:00:00Z', completed: false, source: 'auto-generated' },
    { id: 3, assignment_id: 3, start_time: '2026-12-07T22:00:00Z', end_time: '2026-12-07T23:00:00Z', completed: false, source: 'auto-generated' },
    { id: 4, assignment_id: 1, start_time: '2026-12-06T20:00:00Z', end_time: '2026-12-06T21:00:00Z', completed: true, source: 'auto-generated' },
    { id: 5, assignment_id: 1, start_time: '2026-12-06T18:00:00Z', end_time: '2026-12-06T19:00:00Z', completed: false, source: 'auto-generated' },
  ] });
const proposal = (start, end, assignment_id = 1) => ({ assignment_id, start: Date.parse(start), end: Date.parse(end), title: 'Study' });

test('planner respects classes, blocked hours, kept sessions and the account time zone', () => {
  const context = planningContext(state(), opts, now);
  assert.deepEqual(context.slots[0], { start: now.getTime(), end: Date.parse('2026-12-07T17:00:00Z') });
  assert.deepEqual(context.replaced.map(s => s.id), [2]);
  assert.ok(context.kept.some(s => s.id === 3), 'sessions outside selected assignments stay');
  assert.deepEqual(context.work.map(a => a.assignment_id), [1]);
  assert.equal(context.work[0].needed_minutes, 60, 'only completed past work is credited');
  assert.equal(context.work[0].default_estimate, true);
  const retained = planningContext(state(), { ...opts, replace: false }, now);
  assert.deepEqual(retained.replaced, []);
  assert.equal(retained.work[0].needed_minutes, 0);
});

test('planner rejects overlaps, unknown assignments, after-due work and over-allocation', () => {
  const context = planningContext(state(), opts, now);
  const checked = checkProposals([
    proposal('2026-12-07T16:00:00Z', '2026-12-07T17:00:00Z'),
    proposal('2026-12-07T16:30:00Z', '2026-12-07T17:00:00Z'),
    proposal('2026-12-07T17:00:00Z', '2026-12-07T18:00:00Z'),
    proposal('2026-12-07T20:00:00Z', '2026-12-07T21:00:00Z'),
    proposal('2026-12-08T16:00:00Z', '2026-12-08T17:00:00Z', 999),
    proposal('2026-12-09T16:00:00Z', '2026-12-09T17:00:00Z'),
  ], context, now);
  assert.equal(checked.sessions.length, 1);
  assert.equal(checked.rejected_count, 5);
  assert.equal(checked.coverage[0].remaining_minutes, 0);
});

test('partial plans report exact remaining work and zero-free-time plans keep existing sessions', () => {
  const data = state(); data.assignments[0].estimated_hours = 4;
  const context = planningContext(data, opts, now);
  const checked = checkProposals([proposal('2026-12-07T16:00:00Z', '2026-12-07T17:00:00Z')], context, now);
  assert.equal(checked.coverage[0].remaining_minutes, 120);
  data.blocks = [{ name: 'Away', start_time: now.toISOString(), end_time: '2026-12-11T16:00:00Z', is_recurring: false }];
  assert.equal(planningContext(data, opts, now).slots.length, 0);
  assert.equal(data.sessions.length, 5);
});

test('unsupported recurrence and invalid time ranges stop planning instead of freeing blocked time', () => {
  for (const rule of ['FREQ=MONTHLY', 'FREQ=WEEKLY;BYDAY=1MO', 'FREQ=WEEKLY;BYDAY=MO;COUNT=4', 'FREQ=DAILY;BYDAY=MO', 'FREQ=WEEKLY;BYDAY=MO,']) {
    const data = state(); data.blocks[0].recurrence_rule = rule;
    assert.throws(() => planningContext(data, opts, now), { status: 409 });
  }
  const data = state(); data.blocks[0].end_time = 'invalid';
  assert.throws(() => planningContext(data, opts, now), { status: 409 });
});

test('study windows remain local across daylight saving and reject missing clock times', () => {
  const data = { ...state(), assignments: [], sessions: [], blocks: [], classes: [] };
  const spring = new Date('2027-03-13T16:00:00Z');
  const context = planningContext(data, opts, spring);
  assert.ok(context.slots.some(s => s.start === Date.parse('2027-03-14T15:00:00Z')), '08:00 moves from UTC-8 to UTC-7');
  assert.throws(() => planningContext(data, { ...opts, day_start: '02:30:00' }, spring), { status: 400 });
});

test('preview signatures bind the exact plan to one account and expire without becoming login tokens', () => {
  const payload = { owner: 17, sessions: [{ assignment_id: 1 }], expires: now.getTime() + 900000 };
  const token = signPreview(payload, 'test-only-secret');
  assert.equal(token.split('.').length, 2);
  assert.equal(readPreview(token, 17, 'test-only-secret', now).owner, 17);
  assert.throws(() => readPreview(token, 18, 'test-only-secret', now), { status: 403 });
  assert.throws(() => readPreview(token + 'tampered', 17, 'test-only-secret', now), { status: 400 });
  assert.throws(() => readPreview(token, 17, 'test-only-secret', new Date(now.getTime() + 900000)), { status: 409 });
  assert.throws(() => signPreview(payload, ''), { status: 503 });
});

test('planner validates horizon and session limits and refuses elapsed preview slots', () => {
  for (const options of [{ days: 0 }, { days: 29 }, { day_start: '22:00', day_end: '08:00' }, { max_session_minutes: 29 }]) assert.throws(() => planOptions(options), { status: 400 });
  const checked = checkProposals([proposal('2026-12-07T16:00:00Z', '2026-12-07T17:00:00Z')], planningContext(state(), opts, now), new Date(now.getTime() + 60000));
  assert.equal(checked.sessions.length, 0);
  assert.equal(checked.coverage[0].remaining_minutes, 60);
});

test('completed assignments leave planner eligibility and reopened work returns with the saved estimate', () => {
  const data = state(); data.assignments[0].completed = true;
  assert.equal(planningContext(data, opts, now).work.some(a => a.assignment_id === 1), false);
  data.assignments[0].completed = false; data.assignments[0].estimated_hours = 3;
  assert.equal(planningContext(data, opts, now).work.find(a => a.assignment_id === 1).estimated_hours, 3);
});

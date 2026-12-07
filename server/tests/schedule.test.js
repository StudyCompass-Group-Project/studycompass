import assert from 'node:assert/strict';
import test from 'node:test';
import { buildBusyIntervals } from '../utils/schedule.js';

const tz = 'America/Los_Angeles';
const winterShift = {
  name: 'Overnight job', start_time: '2026-12-06T07:00:00Z', end_time: '2026-12-06T11:00:00Z',
  is_recurring: true, recurrence_rule: 'FREQ=WEEKLY;BYDAY=SA',
};
function busy(block, from, to) {
  return buildBusyIntervals({ blocks: [block], classSchedules: [], sessions: [],
    rangeStart: new Date(from), rangeEnd: new Date(to), tz }).busy;
}
const interval = (start, end) => [{ start: Date.parse(start), end: Date.parse(end) }];

test('recurring overnight shifts preserve 11pm–3am across spring daylight saving', () => {
  assert.deepEqual(busy(winterShift, '2027-03-14T00:00:00Z', '2027-03-15T00:00:00Z'), interval('2027-03-14T07:00:00Z', '2027-03-14T10:00:00Z'));
});

test('recurring overnight shifts preserve 11pm–3am across fall daylight saving', () => {
  assert.deepEqual(busy(winterShift, '2027-11-07T00:00:00Z', '2027-11-08T00:00:00Z'), interval('2027-11-07T06:00:00Z', '2027-11-07T11:00:00Z'));
});

test('a first occurrence on the DST weekend does not shorten every later shift', () => {
  const springFirst = { ...winterShift, start_time: '2027-03-14T07:00:00Z', end_time: '2027-03-14T10:00:00Z' };
  assert.deepEqual(busy(springFirst, '2027-03-21T00:00:00Z', '2027-03-22T00:00:00Z'), interval('2027-03-21T06:00:00Z', '2027-03-21T10:00:00Z'));
});

test('recurrence starts at its stored first date and one-off blocks retain exact instants', () => {
  assert.deepEqual(busy(winterShift, '2026-11-29T00:00:00Z', '2026-11-30T00:00:00Z'), []);
  assert.deepEqual(busy({ ...winterShift, is_recurring: false }, '2026-12-06T08:00:00Z', '2026-12-06T12:00:00Z'), interval('2026-12-06T08:00:00Z', '2026-12-06T11:00:00Z'));
});

test('buffers expand Friday 9–12 to 8:30–12:30 without altering the stored commitment', () => {
  const block = { name: 'Friday job', start_time: '2026-12-11T17:00:00Z', end_time: '2026-12-11T20:00:00Z',
    is_recurring: true, recurrence_rule: 'FREQ=WEEKLY;BYDAY=FR', buffer_before_minutes: 30, buffer_after_minutes: 30 };
  const original = structuredClone(block);
  assert.deepEqual(busy(block, '2026-12-11T08:00:00Z', '2026-12-12T08:00:00Z'), interval('2026-12-11T16:30:00Z', '2026-12-11T20:30:00Z'));
  assert.deepEqual(busy(block, '2026-12-18T08:00:00Z', '2026-12-19T08:00:00Z'), interval('2026-12-18T16:30:00Z', '2026-12-18T20:30:00Z'));
  assert.deepEqual(block, original);
  assert.deepEqual(busy({ ...block, is_recurring: false, buffer_before_minutes: 0 }, '2026-12-11T08:00:00Z', '2026-12-12T08:00:00Z'), interval('2026-12-11T17:00:00Z', '2026-12-11T20:30:00Z'));
});

test('buffers cross range edges and overnight shifts carry an after-buffer from two days earlier', () => {
  const next = { name: 'New year', start_time: '2027-01-01T08:15:00Z', end_time: '2027-01-01T09:00:00Z',
    is_recurring: true, recurrence_rule: 'FREQ=WEEKLY;BYDAY=FR', buffer_before_minutes: 30, buffer_after_minutes: 0 };
  assert.deepEqual(busy(next, '2026-12-31T08:00:00Z', '2027-01-01T08:00:00Z'), interval('2027-01-01T07:45:00Z', '2027-01-01T08:00:00Z'));
  const long = { name: 'Long overnight', start_time: '2026-12-06T07:50:00Z', end_time: '2026-12-07T07:45:00Z',
    is_recurring: true, recurrence_rule: 'FREQ=WEEKLY;BYDAY=SA', buffer_before_minutes: 0, buffer_after_minutes: 60 };
  assert.deepEqual(busy(long, '2026-12-07T08:00:00Z', '2026-12-08T08:00:00Z'), interval('2026-12-07T08:00:00Z', '2026-12-07T08:45:00Z'));
});

test('buffers use real elapsed minutes across spring and fall DST changes', () => {
  const block = { name: 'Early Sunday', start_time: '2026-12-06T11:00:00Z', end_time: '2026-12-06T12:00:00Z',
    is_recurring: true, recurrence_rule: 'FREQ=WEEKLY;BYDAY=SU', buffer_before_minutes: 60, buffer_after_minutes: 15 };
  assert.deepEqual(busy(block, '2027-03-14T08:00:00Z', '2027-03-15T07:00:00Z'), interval('2027-03-14T09:00:00Z', '2027-03-14T11:15:00Z'));
  const fall = { ...block, start_time: '2026-12-06T10:00:00Z', end_time: '2026-12-06T11:00:00Z' };
  assert.deepEqual(busy(fall, '2027-11-07T07:00:00Z', '2027-11-08T08:00:00Z'), interval('2027-11-07T09:00:00Z', '2027-11-07T11:15:00Z'));
});

test('overlapping buffered commitments merge and malformed buffers fail closed', () => {
  const base = { name: 'Job', start_time: '2026-12-11T17:00:00Z', end_time: '2026-12-11T20:00:00Z', is_recurring: false,
    buffer_before_minutes: 30, buffer_after_minutes: 30 };
  const other = { ...base, start_time: '2026-12-11T20:00:00Z', end_time: '2026-12-11T21:00:00Z', buffer_after_minutes: 0 };
  assert.deepEqual(buildBusyIntervals({ blocks: [base, other], classSchedules: [], sessions: [], tz,
    rangeStart: new Date('2026-12-11T08:00:00Z'), rangeEnd: new Date('2026-12-12T08:00:00Z') }).busy,
  interval('2026-12-11T16:30:00Z', '2026-12-11T21:00:00Z'));
  for (const invalid of [-15, 16, 90, null]) assert.throws(() => busy({ ...base, buffer_before_minutes: invalid }, '2026-12-11T08:00:00Z', '2026-12-12T08:00:00Z'));
});

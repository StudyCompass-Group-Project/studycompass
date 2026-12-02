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

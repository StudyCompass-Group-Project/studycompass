import assert from 'node:assert/strict'
import test from 'node:test'
import { availabilityFromApi, availabilityToApi, localDateTime, localTimeToIso } from './availabilityApi.js'
import { availabilityEvents } from './availability.js'

const zone = 'America/Los_Angeles'
const block = { id: '42', title: 'Evening shift', category: 'Work / Job', recurring: true,
  days: [4, 0, 2], start: '17:00', end: '21:00', date: '', startDate: '2026-11-30' }
const row = { id: 42, ...availabilityToApi(block, zone) }

test('weekly multi-day blocks round-trip using the existing API fields and stable database ID', () => {
  assert.deepEqual(row, { id: 42, name: 'Evening shift', category: 'Work/job',
    start_time: '2026-12-01T01:00:00.000Z', end_time: '2026-12-01T05:00:00.000Z',
    is_recurring: true, recurrence_rule: 'FREQ=WEEKLY;BYDAY=MO,WE,FR', buffer_before_minutes: 0, buffer_after_minutes: 0 })
  assert.deepEqual(availabilityFromApi(row, zone), { ...block, days: [0, 2, 4], bufferBefore: 0, bufferAfter: 0 })
  assert.deepEqual(availabilityEvents([availabilityFromApi(row, zone)], '2026-11-23', '2026-11-29'), [])
  assert.equal(availabilityEvents([availabilityFromApi(row, zone)], '2026-11-30', '2026-12-06').length, 3)
})

test('a recurrence begins at the first selected weekday on or after its start date', () => {
  const data = availabilityToApi({ ...block, days: [0], startDate: '2026-12-01' }, zone)
  assert.equal(localDateTime(data.start_time, zone).date, '2026-12-07')
})

test('one-time and overnight blocks retain dates and category across midnight and year boundaries', () => {
  const once = { ...block, recurring: false, days: [], date: '2026-12-31', start: '23:00', end: '02:00', category: 'Other' }
  const data = availabilityToApi(once, zone)
  assert.equal(data.category, 'other')
  assert.equal(data.recurrence_rule, null)
  assert.equal(data.start_time, '2027-01-01T07:00:00.000Z')
  assert.equal(data.end_time, '2027-01-01T10:00:00.000Z')
  const loaded = availabilityFromApi({ id: 42, ...data }, zone)
  assert.deepEqual(availabilityEvents([loaded], '2027-01-01', '2027-01-01').map(({ date, start, end }) => ({ date, start, end })), [{ date: '2027-01-01', start: '00:00', end: '02:00' }])
})

test('all frontend categories map to the existing canonical spellings plus Other', () => {
  for (const [category, expected] of [['Work / Job', 'Work/job'], ['Commute', 'commute'], ['Family / Personal', 'family/personal'], ['Campus Organization', 'campus organization'], ['Other', 'other']]) {
    const data = availabilityToApi({ ...block, category }, zone)
    assert.equal(data.category, expected)
    assert.equal(availabilityFromApi({ id: 42, ...data }, zone).category, category)
  }
})

test('existing daily, weekly-without-days, and prefixed rules are understood', () => {
  assert.deepEqual(availabilityFromApi({ ...row, recurrence_rule: 'FREQ=DAILY' }, zone).days, [0, 1, 2, 3, 4, 5, 6])
  for (const rule of [null, 'FREQ=WEEKLY', 'RRULE:FREQ=WEEKLY;BYDAY=MO']) assert.deepEqual(availabilityFromApi({ ...row, recurrence_rule: rule }, zone).days, [0])
})

test('unsupported recurrence and record shapes fail without silently dropping constraints', () => {
  for (const recurrence_rule of ['FREQ=MONTHLY', 'FREQ=WEEKLY;BYDAY=1MO', 'FREQ=WEEKLY;BYDAY=MO;COUNT=4', 'FREQ=WEEKLY;BYDAY=BOGUS', 'FREQ=WEEKLY;INTERVAL=2', 'FREQ=DAILY;BYDAY=MO']) {
    assert.throws(() => availabilityFromApi({ ...row, recurrence_rule }, zone), /could not be loaded/)
  }
  for (const changes of [{ id: null }, { category: 'unknown' }, { end_time: '2026-12-03T01:00:00Z' }, { start_time: '2026-12-01T01:00:30Z' }]) {
    assert.throws(() => availabilityFromApi({ ...row, ...changes }, zone), /saved record has not been changed/)
  }
})

test('clock times use the account time zone independent of the device time zone', () => {
  assert.equal(localTimeToIso('2026-12-01', '17:00', zone), '2026-12-02T01:00:00.000Z')
  assert.equal(localTimeToIso('2026-07-01', '17:00', zone), '2026-07-02T00:00:00.000Z')
  assert.equal(localTimeToIso('2026-12-01', '09:00', 'Asia/Kathmandu'), '2026-12-01T03:15:00.000Z')
  assert.deepEqual(localDateTime('2026-12-02T01:00:00Z', zone), { date: '2026-12-01', time: '17:00', seconds: 0 })
})

test('DST gaps and repeated clock times cannot silently shift a saved commitment', () => {
  assert.throws(() => localTimeToIso('2027-03-14', '02:30', zone), /does not exist/)
  assert.throws(() => localTimeToIso('2027-11-07', '01:30', zone), /occurs twice/)
  assert.equal(localTimeToIso('2027-03-14', '03:00', zone), '2027-03-14T10:00:00.000Z')
  const spring = availabilityToApi({ ...block, recurring: false, date: '2027-03-13', start: '23:00', end: '03:00' }, zone)
  assert.equal((Date.parse(spring.end_time) - Date.parse(spring.start_time)) / 3600000, 3)
})

test('buffers persist independently without changing commitment times or legacy zero defaults', () => {
  const data = availabilityToApi({ ...block, bufferBefore: 30, bufferAfter: 0 }, zone)
  assert.equal(data.buffer_before_minutes, 30)
  assert.equal(data.buffer_after_minutes, 0)
  assert.equal(data.start_time, row.start_time)
  assert.equal(data.end_time, row.end_time)
  const loaded = availabilityFromApi({ id: 42, ...data }, zone)
  assert.equal(loaded.bufferBefore, 30)
  assert.equal(loaded.bufferAfter, 0)
  const legacy = { ...row }
  delete legacy.buffer_before_minutes
  delete legacy.buffer_after_minutes
  assert.equal(availabilityFromApi(legacy, zone).bufferBefore, 0)
  assert.equal(availabilityFromApi(legacy, zone).bufferAfter, 0)
  for (const invalid of [-15, 16, 90, 1.5, null, '15']) {
    assert.throws(() => availabilityToApi({ ...block, bufferBefore: invalid }, zone), /0, 15, 30, or 60/)
    assert.throws(() => availabilityFromApi({ ...row, buffer_after_minutes: invalid }, zone), /could not be loaded/)
  }
})

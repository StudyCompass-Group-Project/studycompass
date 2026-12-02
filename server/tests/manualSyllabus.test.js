import assert from 'node:assert/strict';
import test from 'node:test';
import { parseManualSyllabus } from '../utils/manualSyllabus.js';

const zone = 'America/Los_Angeles';
const review = () => ({ id: 'manual-one', isSample: false,
  source: { name: 'course.pdf', type: 'application/pdf', size: 20, lastModified: 42 },
  course: { name: 'Project Design', code: 'COMP 490', instructor: 'Instructor', term: 'Fall 2026', topics: 'Testing', notes: 'Team project' },
  deadlines: [{ id: 'project', title: 'Final presentation', kind: 'Project', topic: 'Testing', date: '2026-12-08', time: '', planningTime: '20:00', notes: 'Bring slides' }] });

test('manual parsing preserves reviewed metadata and an unknown source time while using the chosen account-zone cutoff', () => {
  const parsed = parseManualSyllabus(review(), zone);
  assert.equal(parsed.review.deadlines[0].time, '');
  assert.equal(parsed.review.deadlines[0].planningTime, '20:00');
  assert.equal(parsed.assignments[0].due_date, '2026-12-09T04:00:00.000Z');
  assert.match(parsed.assignments[0].description, /Due time not stated/);
  assert.match(parsed.assignments[0].description, /Manually reviewed/);
  assert.equal(parsed.course.units, null);
  assert.deepEqual(parsed.class_schedule, []);
  assert.equal(parsed.review.course.topics, 'Testing');
});

test('known due times override stale planning cutoffs and sample provenance stays explicit', () => {
  const draft = review(); draft.isSample = true; draft.deadlines[0].time = '17:00';
  const parsed = parseManualSyllabus(draft, zone);
  assert.equal(parsed.review.deadlines[0].planningTime, '');
  assert.equal(parsed.assignments[0].due_date, '2026-12-09T01:00:00.000Z');
  assert.match(parsed.assignments[0].description, /Reviewed sample data/);
});

test('manual parsing rejects missing cutoffs, impossible dates, DST gaps and repeated clock times', () => {
  for (const change of [{ planningTime: '' }, { date: '2026-02-30' }, { date: '2026-03-08', planningTime: '02:30' }, { date: '2026-11-01', planningTime: '01:30' }]) {
    const draft = review(); Object.assign(draft.deadlines[0], change);
    assert.throws(() => parseManualSyllabus(draft, zone), { status: 400 });
  }
});

test('manual parsing rejects malformed or excessive input and duplicate deadlines', () => {
  const cases = [draft => { draft.course.code = 'x'.repeat(51); },
    draft => { draft.deadlines[0].title = 'x'.repeat(256); },
    draft => { draft.source.type = 'text/html'; },
    draft => { draft.source.size = 10 * 1024 * 1024 + 1; },
    draft => { draft.deadlines.push({ ...draft.deadlines[0], id: 'second', title: ' FINAL PRESENTATION ' }); },
    draft => { draft.deadlines = Array(101).fill(draft.deadlines[0]); },
    draft => { draft.course.notes = 'x'.repeat(1000001); }];
  for (const change of cases) { const draft = review(); change(draft); assert.throws(() => parseManualSyllabus(draft, zone), { status: 400 }); }
  const empty = review(); empty.deadlines = [];
  assert.deepEqual(parseManualSyllabus(empty, zone).assignments, []);
});

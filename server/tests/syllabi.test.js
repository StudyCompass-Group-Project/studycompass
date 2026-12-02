import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import pool from '../db/index.js';
import syllabusRoutes from '../routes/syllabi.js';

// Real Express routes with a transaction-aware database stub. No Neon writes,
// provider credentials, PDF uploads, or AI requests are needed.
test('manual review and existing apply routes preserve ownership, recover retries and roll back partial approvals', async t => {
  const zone = 'America/Los_Angeles';
  const review = { id: 'draft-one', isSample: false,
    source: { name: 'course.pdf', type: 'application/pdf', size: 20, lastModified: 42 },
    course: { name: 'Project Design', code: 'COMP 490', instructor: 'Instructor', term: 'Fall 2026', topics: 'Testing', notes: 'Team project' },
    deadlines: [{ id: 'project', title: 'Final presentation', kind: 'Project', topic: 'Testing', date: '2026-12-08', time: '', planningTime: '20:00', notes: 'Bring slides' }] };
  const body = { confirmed: true, timezone: zone, review };
  let database = { syllabi: [], courses: [], assignments: [] };
  let failAssignment = false, loseClaim = false, nextSyllabus = 1, nextCourse = 1, nextAssignment = 1;
  const statements = [];
  const result = rows => ({ rows, rowCount: rows.length });
  const publicRow = row => ({ ...row, parsed: row.parsed_metadata, status: row.applied_at ? 'applied' : 'pending' });
  function query(db, sql, values = []) {
    const q = sql.replace(/\s+/g, ' ').trim(); statements.push(q);
    if (q.startsWith('SELECT timezone')) { assert.match(q, /WHERE id = \$1/); return result([{ timezone: zone }]); }
    if (q.startsWith('SELECT pg_advisory_xact_lock')) { assert.equal(values[0], 17); return result([]); }
    if (q.includes("parsed_metadata->>'manual_draft_id' = $2")) {
      assert.match(q, /WHERE user_id = \$1/);
      return result(db.syllabi.filter(row => row.user_id === values[0] && row.parsed_metadata.manual_draft_id === values[1]).map(publicRow).slice(0, 1));
    }
    if (q.startsWith('INSERT INTO syllabi')) {
      const row = { id: nextSyllabus++, user_id: values[0], course_id: null, original_filename: values[1], parsed_metadata: JSON.parse(values[2]), uploaded_at: '2026-12-02T16:00:00Z', applied_at: null };
      db.syllabi.push(row); return result([publicRow(row)]);
    }
    if (q.startsWith('SELECT id, course_id, parsed_metadata')) {
      assert.match(q, /WHERE id = \$1 AND user_id = \$2/);
      return result(db.syllabi.filter(row => row.id === Number(values[0]) && row.user_id === values[1]));
    }
    if (q.startsWith('SELECT s.id')) {
      assert.match(q, /WHERE s.user_id = \$1/);
      return result(db.syllabi.filter(row => row.user_id === values[0]).map(row => ({ ...publicRow(row), parsed: values[3] ? row.parsed_metadata : null })));
    }
    if (q.startsWith('UPDATE syllabi SET applied_at')) {
      assert.match(q, /user_id = \$2 AND applied_at IS NULL RETURNING id/);
      if (loseClaim) { loseClaim = false; return result([]); }
      const row = db.syllabi.find(row => row.id === values[0] && row.user_id === values[1] && !row.applied_at);
      if (!row) return result([]);
      row.applied_at = '2026-12-02T16:01:00Z'; return result([{ id: row.id }]);
    }
    if (q.startsWith('INSERT INTO courses')) {
      const row = { id: nextCourse++, user_id: values[0], name: values[1], code: values[2], semester: values[3], teacher_name: values[4], units: values[5] };
      db.courses.push(row); return result([{ id: row.id }]);
    }
    if (q.startsWith('UPDATE syllabi SET course_id')) { db.syllabi.find(row => row.id === values[1]).course_id = values[0]; return result([]); }
    if (q.startsWith('SELECT id, title, due_date FROM assignments')) return result(db.assignments.filter(row => row.course_id === values[0]));
    if (q.startsWith('INSERT INTO assignments')) {
      if (failAssignment) { failAssignment = false; throw new Error('Simulated write failure'); }
      assert.match(q, /RETURNING id/);
      const row = { id: nextAssignment++, course_id: values[0], title: values[1], description: values[2], due_date: values[3], completed: false };
      db.assignments.push(row); return result([{ id: row.id }]);
    }
    if (q.startsWith('UPDATE syllabi SET parsed_metadata')) { db.syllabi.find(row => row.id === values[1]).parsed_metadata = JSON.parse(values[0]); return result([]); }
    throw new Error('Unexpected SQL: ' + q);
  }
  t.mock.method(pool, 'query', async (sql, values) => query(database, sql, values));
  t.mock.method(pool, 'connect', async () => {
    let transaction;
    return { release() {}, async query(sql, values) {
      if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) {
        statements.push(sql);
        if (sql === 'BEGIN') transaction = structuredClone(database);
        if (sql === 'COMMIT') database = transaction;
        return result([]);
      }
      return query(transaction, sql, values);
    } };
  });
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use('/api/syllabi', (req, _res, next) => { req.userId = Number(req.headers['x-test-user'] || 17); next(); }, syllabusRoutes);
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: error.message }));
  const server = await new Promise(resolve => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  async function call(method, path, payload, user = 17) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/syllabi${path}`, { method,
      headers: { 'Content-Type': 'application/json', 'X-Test-User': String(user) }, ...(payload ? { body: JSON.stringify(payload) } : {}) });
    return { status: response.status, data: await response.json() };
  }
  try {
    assert.equal((await call('POST', '/manual', { ...body, confirmed: false })).status, 400);
    assert.equal(statements.length, 0);
    assert.equal((await call('POST', '/manual', { ...body, timezone: 'UTC' })).status, 409);
    const prepared = await call('POST', '/manual', { ...body, user_id: 18 });
    assert.equal(prepared.status, 201); assert.equal(prepared.data.status, 'pending');
    assert.equal(database.syllabi[0].user_id, 17);
    assert.equal(database.courses.length, 0); assert.equal(database.assignments.length, 0);
    assert.ok(statements.findIndex(q => q.startsWith('SELECT pg_advisory')) < statements.findIndex(q => q.includes("parsed_metadata->>'manual_draft_id' = $2")));
    const retry = await call('POST', '/manual', body);
    assert.equal(retry.status, 200); assert.equal(retry.data.id, prepared.data.id); assert.equal(database.syllabi.length, 1);
    assert.deepEqual((await call('GET', '?include_parsed=true', undefined, 18)).data, []);
    assert.equal((await call('GET', '?include_parsed=true')).data[0].parsed.review.course.topics, 'Testing');
    assert.equal((await call('GET', '')).data[0].parsed, null);
    assert.equal((await call('GET', '?include_parsed=bogus')).status, 400);
    const applyPath = `/${prepared.data.id}/apply`;
    assert.equal((await call('POST', applyPath, body, 18)).status, 404);
    assert.equal((await call('POST', applyPath, { ...body, confirmed: false })).status, 400);
    const edits = structuredClone(body); edits.review.course.name = 'Reviewed course'; edits.review.deadlines[0].title = 'Edited deadline';
    const applied = await call('POST', applyPath, edits);
    assert.equal(applied.status, 200); assert.equal(applied.data.assignments_created, 1);
    assert.equal(database.courses[0].name, 'Reviewed course'); assert.equal(database.courses[0].units, null);
    assert.equal(database.assignments[0].title, 'Edited deadline');
    assert.equal(database.assignments[0].due_date, '2026-12-09T04:00:00.000Z');
    assert.deepEqual(database.syllabi[0].parsed_metadata.applied_assignment_links, [{ assignment_id: database.assignments[0].id, deadline_id: 'project', due_date: '2026-12-09T04:00:00.000Z' }]);
    assert.equal((await call('POST', applyPath, edits)).status, 409);
    assert.equal((await call('POST', '/manual', edits)).data.status, 'applied');
    assert.equal(database.courses.length, 1);

    const second = structuredClone(body); second.review.id = 'second-review';
    const pending = await call('POST', '/manual', second);
    failAssignment = true;
    assert.equal((await call('POST', `/${pending.data.id}/apply`, second)).status, 500);
    assert.equal(statements.at(-1), 'ROLLBACK');
    assert.equal(database.courses.length, 1); assert.equal(database.assignments.length, 1);
    assert.equal(database.syllabi.find(row => row.id === pending.data.id).applied_at, null);
    loseClaim = true;
    assert.equal((await call('POST', `/${pending.data.id}/apply`, second)).status, 409);
    assert.equal(statements.at(-1), 'ROLLBACK'); assert.equal(database.courses.length, 1);
    assert.equal((await call('POST', `/${pending.data.id}/apply`, second)).status, 200);
    assert.equal(database.courses.length, 2); assert.equal(database.assignments.length, 2);

    // The coworkers' extracted-syllabus contract still works without manual fields.
    database.syllabi.push({ id: nextSyllabus++, user_id: 17, course_id: null, applied_at: null,
      parsed_metadata: { course: { name: 'Previously extracted course' }, assignments: [{ title: 'Old extracted assignment', due_date: '2026-12-12T12:00:00Z' }], class_schedule: [] } });
    assert.equal((await call('POST', `/${database.syllabi.at(-1).id}/apply`, {})).status, 200);
    assert.equal(database.assignments.at(-1).title, 'Old extracted assignment');
    assert.equal(database.courses.length, 3);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await pool.end();
  }
});

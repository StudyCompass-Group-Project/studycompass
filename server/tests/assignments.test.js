import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import pool from '../db/index.js';
import assignmentRoutes from '../routes/assignments.js';
import { parseAssignmentDeadline, assertAssignmentUnchanged, assignmentSnapshot } from '../utils/assignment.js';

test('assignment deadlines reject invalid dates, missing offsets, and invalid clock times', () => {
  assert.equal(parseAssignmentDeadline('2026-12-14T17:00:00-08:00'), '2026-12-15T01:00:00.000Z');
  for (const invalid of ['2026-02-30T17:00:00Z', '2026-12-14', '2026-12-14T17:00', '2026-12-14T24:00:00Z', 'bad', null])
    assert.throws(() => parseAssignmentDeadline(invalid), { status: 400 });
});

test('stale editor checks compare content, deadline, status and estimates, while accepting legacy callers', () => {
  const row = { course_id: 3, title: 'Final', description: null, due_date: new Date('2026-12-15T01:00:00Z'), completed: false, estimated_hours: '2.00' };
  const expected = { course_id: 3, title: 'Final', description: null, due_date: '2026-12-15T01:00:00.000Z', completed: false, estimated_hours: 2 };
  assert.deepEqual(assignmentSnapshot(row), expected);
  assert.doesNotThrow(() => assertAssignmentUnchanged(row, expected));
  assert.doesNotThrow(() => assertAssignmentUnchanged(row, undefined));
  for (const change of [{ title: 'Changed' }, { completed: true }, { estimated_hours: 3 }, { description: 'Updated notes' }, { due_date: '2026-12-16T01:00:00Z' }])
    assert.throws(() => assertAssignmentUnchanged({ ...row, ...change }, expected), { status: 409 });
  for (const bad of [null, {}, { ...expected, completed: 'false' }, { ...expected, estimated_hours: '2' }])
    assert.throws(() => assertAssignmentUnchanged(row, bad), { status: 400 });
});

test('assignment routes persist CRUD, enforce ownership, protect stale editors, and roll back session cleanup', async t => {
  const now = Date.parse('2026-12-08T18:00:00Z'), zone = 'America/Los_Angeles';
  let database = { users: [{ id: 17, timezone: zone }, { id: 18, timezone: zone }],
    courses: [{ id: 3, user_id: 17, name: 'Design' }, { id: 4, user_id: 18, name: 'Other account' }], assignments: [], sessions: [] };
  let nextId = 9, failDelete = false;
  const queries = [], result = rows => ({ rows: structuredClone(rows), rowCount: rows.length });
  const owned = (db, row, userId) => db.courses.some(c => c.id === row.course_id && c.user_id === userId);
  function query(db, sql, values = []) {
    const q = sql.replace(/\s+/g, ' ').trim(); queries.push(q);
    if (q.startsWith('SET LOCAL')) return result([]);
    if (q.startsWith('SELECT id, timezone FROM users')) {
      assert.match(q, /WHERE id = \$1 FOR UPDATE/); return result(db.users.filter(u => u.id === values[0]));
    }
    if (q.startsWith('SELECT 1 FROM courses')) return result(db.courses.filter(c => c.id === values[0] && c.user_id === values[1]));
    if (q.startsWith('SELECT a.id')) {
      const byId = q.includes('WHERE a.id = $1');
      assert.match(q, byId ? /c.user_id = \$2/ : /c.user_id = \$1/);
      return result(db.assignments.filter(a => (!byId || a.id === Number(values[0])) && owned(db, a, values[byId ? 1 : 0])));
    }
    if (q.startsWith('INSERT INTO assignments')) {
      const row = { id: nextId++, course_id: values[0], title: values[1], description: values[2], due_date: values[3], completed: values[4], estimated_hours: values[5] };
      db.assignments.push(row); return result([{ id: row.id }]);
    }
    if (q.startsWith('UPDATE assignments')) {
      assert.match(q, /course_id IN \(SELECT id FROM courses WHERE user_id = \$/);
      const row = db.assignments.find(a => a.id === Number(values.at(-2)) && owned(db, a, values.at(-1)));
      if (!row) return result([]);
      const columns = q.split(' SET ')[1].split(' WHERE ')[0].split(', ').map(part => part.split(' = ')[0]);
      columns.forEach((column, i) => { row[column] = values[i]; });
      return result([row]);
    }
    if (q.startsWith('DELETE FROM study_sessions')) {
      assert.match(q, /user_id = \$1 AND assignment_id = \$2/);
      assert.match(q, /source = 'auto-generated' AND completed IS FALSE AND start_time > statement_timestamp\(\)/);
      const removed = db.sessions.filter(s => s.user_id === values[0] && s.assignment_id === Number(values[1]) && s.source === 'auto-generated' && s.completed === false && Date.parse(s.start_time) > now);
      db.sessions = db.sessions.filter(s => !removed.includes(s));
      return result(removed.map(s => ({ id: s.id })));
    }
    if (q.startsWith('DELETE FROM assignments')) {
      assert.match(q, /course_id IN \(SELECT id FROM courses WHERE user_id = \$2\)/);
      if (failDelete) { failDelete = false; throw new Error('Simulated deletion failure'); }
      const row = db.assignments.find(a => a.id === Number(values[0]) && owned(db, a, values[1]));
      if (!row) return result([]);
      db.assignments = db.assignments.filter(a => a !== row);
      for (const session of db.sessions) if (session.assignment_id === row.id) session.assignment_id = null; // existing ON DELETE SET NULL
      return result([row]);
    }
    throw new Error('Unexpected query: ' + q);
  }
  t.mock.method(pool, 'query', async (sql, values) => query(database, sql, values));
  t.mock.method(pool, 'connect', async () => {
    let transaction;
    return { release() {}, async query(sql, values) {
      if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) {
        queries.push(sql);
        if (sql === 'BEGIN') transaction = structuredClone(database);
        if (sql === 'COMMIT') database = transaction;
        return result([]);
      }
      return query(transaction, sql, values);
    } };
  });
  const app = express(); app.use(express.json());
  app.use('/api/assignments', (req, _res, next) => { req.userId = Number(req.headers['x-test-user'] || 17); next(); }, assignmentRoutes);
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: error.message }));
  const server = await new Promise(resolve => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  async function call(method, path, body, user = 17) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/assignments${path}`, { method,
      headers: { 'Content-Type': 'application/json', 'X-Test-User': String(user) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, data: await response.json() };
  }
  const payload = { course_id: 3, title: 'Final', description: 'Notes', due_date: '2026-12-15T01:00:00Z', estimated_hours: 2, timezone: zone };
  const snapshot = row => ({ course_id: row.course_id, title: row.title, description: row.description, due_date: row.due_date, completed: row.completed, estimated_hours: row.estimated_hours });
  try {
    assert.equal((await call('POST', '', { ...payload, course_id: 4 })).status, 404);
    assert.equal((await call('POST', '', { ...payload, timezone: 'UTC' })).status, 409);
    for (const change of [{ title: ' ' }, { due_date: '2026-02-30T17:00:00Z' }, { estimated_hours: -1 }]) assert.equal((await call('POST', '', { ...payload, ...change })).status, 400);
    assert.equal(database.assignments.length, 0);
    const created = await call('POST', '', { ...payload, user_id: 18 });
    assert.equal(created.status, 201); assert.equal(created.data.course_id, 3); assert.equal(created.data.completed, false);
    const id = created.data.id, path = `/${id}`;
    assert.deepEqual((await call('GET', '')).data, [created.data]);
    assert.deepEqual((await call('GET', '', undefined, 18)).data, []);
    assert.equal((await call('PATCH', path, { title: 'Stolen' }, 18)).status, 404);
    assert.equal((await call('DELETE', path, { confirmed: true, remove_future_sessions: true }, 18)).status, 404);
    assert.equal((await call('PATCH', path, { course_id: 4 })).status, 404);

    const changed = await call('PATCH', path, { title: 'Updated final', due_date: '2026-12-16T02:00:00Z', expected: snapshot(created.data), timezone: zone });
    assert.equal(changed.status, 200); assert.equal(changed.data.title, 'Updated final');
    assert.equal(changed.data.due_date, '2026-12-16T02:00:00.000Z');
    assert.deepEqual(changed.data.removed_session_ids, []);
    assert.equal((await call('PATCH', path, { description: 'Stale edit', expected: snapshot(created.data) })).status, 409);
    assert.equal((await call('DELETE', path, { confirmed: true, expected: snapshot(created.data) })).status, 409);
    assert.equal((await call('PATCH', path, { completed: true, remove_future_sessions: 'yes' })).status, 400);

    const baseSession = { user_id: 17, assignment_id: id, source: 'auto-generated', completed: false, start_time: '2026-12-08T19:00:00Z', end_time: '2026-12-08T20:00:00Z' };
    database.sessions = [{ ...baseSession, id: 1 }, { ...baseSession, id: 2, source: 'manual' }, { ...baseSession, id: 3, completed: true },
      { ...baseSession, id: 4, start_time: '2026-12-08T17:30:00Z' }, { ...baseSession, id: 5, start_time: '2026-12-07T18:00:00Z', end_time: '2026-12-07T19:00:00Z' },
      { ...baseSession, id: 6, assignment_id: 999 }, { ...baseSession, id: 7, user_id: 18, assignment_id: 999 }];
    const completed = await call('PATCH', path, { completed: true, remove_future_sessions: true, expected: snapshot(changed.data), timezone: zone });
    assert.equal(completed.status, 200); assert.equal(completed.data.completed, true);
    assert.deepEqual(completed.data.removed_session_ids, [1]);
    assert.deepEqual(database.sessions.map(s => s.id), [2, 3, 4, 5, 6, 7]);
    const reopened = await call('PATCH', path, { completed: false, expected: snapshot(completed.data) });
    assert.equal(reopened.status, 200); assert.equal(reopened.data.completed, false);
    assert.equal((await call('GET', path)).data.completed, false, 'a fresh read sees reopened status');

    database.sessions.push({ ...baseSession, id: 8 });
    const beforeFailure = structuredClone(database); failDelete = true;
    const deletion = { confirmed: true, remove_future_sessions: true, expected: snapshot(reopened.data), timezone: zone };
    assert.equal((await call('DELETE', path, deletion)).status, 500);
    assert.equal(queries.at(-1), 'ROLLBACK'); assert.deepEqual(database, beforeFailure);
    assert.equal((await call('DELETE', path, { ...deletion, confirmed: false })).status, 400);
    const removed = await call('DELETE', path, deletion);
    assert.equal(removed.status, 200); assert.deepEqual(removed.data.removed_session_ids, [8]);
    assert.equal((await call('GET', path)).status, 404);
    assert.deepEqual((await call('GET', '')).data, []);
    assert.deepEqual(database.sessions.filter(s => s.assignment_id === null).map(s => s.id), [2, 3, 4, 5]);
    assert.ok(database.sessions.some(s => s.id === 6 && s.assignment_id === 999));
    assert.ok(queries.some(q => q.endsWith('FOR UPDATE OF a')));

    // Existing teammates' clients can still PATCH without a snapshot, and
    // omitting the new cleanup flag keeps all saved sessions.
    const legacy = await call('POST', '', payload);
    database.sessions.push({ ...baseSession, id: 10, assignment_id: legacy.data.id });
    assert.equal((await call('PATCH', `/${legacy.data.id}`, { estimated_hours: null, completed: true })).status, 200);
    assert.ok(database.sessions.some(s => s.id === 10));
  } finally { await new Promise(resolve => server.close(resolve)); await pool.end(); }
});

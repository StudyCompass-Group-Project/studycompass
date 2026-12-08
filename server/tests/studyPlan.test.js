import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import pool from '../db/index.js';
import { createStudyPlanRouter } from '../routes/studyPlan.js';
import { HttpError } from '../utils/validate.js';

test('plan routes preview without writing, apply exact sessions, reject stale/replayed previews, and roll back failures', async t => {
  let now = new Date('2026-12-07T16:00:00Z');
  let database = { timezone: 'America/Los_Angeles', courses: [{ id: 1, name: 'Project Design' }],
    assignments: [{ id: 1, course_id: 1, title: 'Final', description: '', due_date: '2026-12-09T01:00:00.000Z', completed: false, estimated_hours: 2 }],
    blocks: [{ id: 1, name: 'Job', start_time: '2026-12-07T17:00:00.000Z', end_time: '2026-12-07T18:00:00.000Z', is_recurring: false }], classes: [],
    sessions: [{ id: 1, course_id: 1, assignment_id: 1, title: 'Old generated', start_time: '2026-12-07T20:00:00.000Z', end_time: '2026-12-07T21:00:00.000Z', completed: false, source: 'auto-generated' },
      { id: 2, course_id: 1, assignment_id: null, title: 'Keep manual', start_time: '2026-12-07T18:00:00.000Z', end_time: '2026-12-07T19:00:00.000Z', completed: false, source: 'manual' }] };
  const queries = [], rows = items => ({ rows: structuredClone(items), rowCount: items.length });
  let nextId = 10, failInsert = 0, providerFailure = false, aiCalls = 0, quotaCalls = 0;
  function query(db, sql, values = []) {
    const q = sql.replace(/\s+/g, ' ').trim(); queries.push(q);
    if (q.startsWith('SET LOCAL')) return rows([]);
    if (q.startsWith('SELECT')) {
      assert.equal(values[0], 17, 'all planning reads use the authenticated account');
      if (q.startsWith('SELECT u.id')) { assert.match(q, /WHERE u.id = \$1/); return rows([{ id: 17, timezone: db.timezone }]); }
      if (q.startsWith('SELECT c.id')) { assert.match(q, /WHERE c.user_id = \$1/); return rows(db.courses); }
      if (q.startsWith('SELECT a.id')) { assert.match(q, /WHERE c.user_id = \$1/); return rows(db.assignments); }
      if (q.startsWith('SELECT b.id')) {
        assert.match(q, /WHERE b.user_id = \$1/);
        assert.match(q, /b.buffer_before_minutes, b.buffer_after_minutes/);
        return rows(db.blocks);
      }
      if (q.startsWith('SELECT cs.id')) { assert.match(q, /WHERE c.user_id = \$1/); return rows(db.classes); }
      if (q.startsWith('SELECT ss.id')) { assert.match(q, /WHERE ss.user_id = \$1/); return rows(db.sessions); }
    }
    if (q.startsWith('DELETE FROM study_sessions')) {
      assert.equal(values[0], 17); assert.match(q, /id = ANY\(\$2::int\[\]\)/);
      const before = db.sessions.length;
      db.sessions = db.sessions.filter(s => !values[1].includes(s.id));
      return { rows: [], rowCount: before - db.sessions.length };
    }
    if (q.startsWith('INSERT INTO study_sessions')) {
      assert.equal(values[0], 17);
      if (failInsert && --failInsert === 0) throw new Error('Simulated insert failure');
      const session = { id: nextId++, course_id: values[1], assignment_id: values[2], title: values[3], start_time: values[4], end_time: values[5], completed: false, source: 'auto-generated' };
      db.sessions.push(session); return rows([session]);
    }
    throw new Error('Unexpected SQL: ' + q);
  }
  t.mock.method(pool, 'query', async (sql, values) => query(database, sql, values));
  t.mock.method(pool, 'connect', async () => {
    let transaction;
    return { release() {}, async query(sql, values) {
      if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) {
        queries.push(sql);
        if (sql === 'BEGIN') transaction = structuredClone(database);
        if (sql === 'COMMIT') database = transaction;
        return rows([]);
      }
      return query(transaction, sql, values);
    } };
  });
  const app = express(); app.use(express.json({ limit: '2mb' }));
  app.use('/api/study-plan', (req, _res, next) => { req.userId = Number(req.headers['x-test-user'] || 17); next(); }, createStudyPlanRouter({
    clock: () => now, secret: () => 'test-only-secret', quota: () => { quotaCalls++; },
    generate: async input => {
      aiCalls++;
      if (providerFailure) throw new HttpError(503, 'AI service busy');
      assert.equal(input.timezone, 'America/Los_Angeles');
      return { notes: 'Two sessions', proposed: [
        { assignment_id: 1, title: 'First session', start: Date.parse('2026-12-07T16:00:00Z'), end: Date.parse('2026-12-07T17:00:00Z') },
        { assignment_id: 1, title: 'Second session', start: Date.parse('2026-12-07T20:00:00Z'), end: Date.parse('2026-12-07T21:00:00Z') },
      ] };
    },
  }));
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: error.message }));
  const server = await new Promise(resolve => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  async function call(path, body, user = 17) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/study-plan${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Test-User': String(user) }, body: JSON.stringify(body) });
    return { status: response.status, data: await response.json() };
  }
  const options = { days: 3, dry_run: true, replace: true, timezone: 'America/Los_Angeles' };
  const preview = async () => {
    const r = await call('/generate', options);
    assert.equal(r.status, 200, r.data.error); assert.equal(r.data.sessions.length, 2);
    return r.data;
  };
  try {
    assert.equal((await call('/generate', { ...options, days: 29 })).status, 400);
    assert.equal((await call('/generate', { ...options, timezone: 'UTC' })).status, 409);
    const before = structuredClone(database);
    const first = await preview(); assert.deepEqual(database, before); assert.equal(aiCalls, 1);
    assert.equal(first.replacements.length, 1); assert.equal(first.coverage[0].remaining_minutes, 0);
    assert.ok(!queries.some(q => q.startsWith('INSERT') || q.startsWith('DELETE')));
    const apply = { confirmed: true, preview_token: first.preview_token };
    assert.equal((await call('/apply', { ...apply, confirmed: false })).status, 400);
    assert.equal((await call('/apply', apply, 18)).status, 403);
    assert.equal((await call('/apply', { ...apply, preview_token: apply.preview_token + 'bad' })).status, 400);
    const saved = await call('/apply', { ...apply, sessions: [{ title: 'Ignore this client replacement' }] });
    assert.equal(saved.status, 201, saved.data.error); assert.equal(saved.data.replaced_previous, 1);
    assert.deepEqual(saved.data.sessions.map(({ id, completed, source, ...s }) => s), first.sessions);
    assert.equal(aiCalls, 1, 'applying does not regenerate with AI');
    assert.ok(database.sessions.some(s => s.id === 2)); assert.equal(database.sessions.length, 3);
    for (const alias of ['u', 'c', 'a', 'b', 'cs', 'ss']) assert.ok(queries.some(q => q.endsWith('FOR UPDATE OF ' + alias)));
    assert.equal((await call('/apply', apply)).status, 409); assert.equal(database.sessions.length, 3);

    const beforeBuffer = await preview(), unchangedPlan = structuredClone(database.sessions);
    database.blocks[0].buffer_before_minutes = 30;
    const oldPreview = await call('/apply', { confirmed: true, preview_token: beforeBuffer.preview_token });
    assert.equal(oldPreview.status, 409);
    assert.deepEqual(database.sessions, unchangedPlan, 'a buffer-only edit invalidates the preview without changing saved sessions');
    const buffered = await call('/generate', options);
    assert.equal(buffered.status, 200);
    assert.equal(buffered.data.sessions.length, 1, 'AI session touching a new buffer is rejected by the server');
    assert.equal(buffered.data.sessions[0].title, 'Second session');
    assert.deepEqual(database.sessions, unchangedPlan);
    database.blocks[0].buffer_before_minutes = 0;

    for (const change of [{ title: 'Renamed final' }, { completed: true }, { estimated_hours: 3 }, { due_date: '2026-12-08T16:00:00.000Z' }]) {
      const oldAssignment = structuredClone(database.assignments[0]), oldSessions = structuredClone(database.sessions);
      const beforeEdit = await preview();
      Object.assign(database.assignments[0], change);
      assert.equal((await call('/apply', { confirmed: true, preview_token: beforeEdit.preview_token })).status, 409);
      assert.deepEqual(database.sessions, oldSessions, 'an assignment edit invalidates the preview without replacing saved sessions');
      database.assignments[0] = oldAssignment;
    }

    const stale = await preview(); database.blocks[0].end_time = '2026-12-07T18:30:00.000Z';
    assert.equal((await call('/apply', { confirmed: true, preview_token: stale.preview_token })).status, 409);
    assert.equal(database.sessions.length, 3);
    const retry = await preview(); const oldPlan = structuredClone(database.sessions); failInsert = 2;
    assert.equal((await call('/apply', { confirmed: true, preview_token: retry.preview_token })).status, 500);
    assert.equal(queries.at(-1), 'ROLLBACK'); assert.deepEqual(database.sessions, oldPlan);
    now = new Date('2026-12-07T16:01:00Z');
    assert.equal((await call('/apply', { confirmed: true, preview_token: retry.preview_token })).status, 409);
    now = new Date('2026-12-07T16:16:00Z');
    assert.equal((await call('/apply', { confirmed: true, preview_token: retry.preview_token })).status, 409);
    now = new Date('2026-12-07T16:00:00Z');
    providerFailure = true;
    assert.equal((await call('/generate', options)).status, 503); assert.deepEqual(database.sessions, oldPlan);
    providerFailure = false;
    const callsBefore = aiCalls;
    database.blocks = [{ id: 5, name: 'Away', start_time: now.toISOString(), end_time: '2026-12-12T16:00:00Z', is_recurring: false }];
    const empty = await call('/generate', options);
    assert.equal(empty.data.sessions.length, 0); assert.equal(empty.data.preview_token, null); assert.deepEqual(empty.data.replacements, []);
    assert.equal(aiCalls, callsBefore); assert.deepEqual(database.sessions, oldPlan);
    database.assignments[0].completed = true;
    const done = await call('/generate', options);
    assert.match(done.data.message, /Nothing to plan/); assert.equal(aiCalls, callsBefore);
    assert.equal(aiCalls, quotaCalls);
  } finally { await new Promise(resolve => server.close(resolve)); await pool.end(); }
});

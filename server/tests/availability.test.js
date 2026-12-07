import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import pool from '../db/index.js';
import availabilityRoutes from '../routes/availability.js';

// Exercise the existing Express handlers with a stubbed database. No Neon
// credentials or live database writes are used by these tests.
test('availability routes accept the UI contract and scope every operation to the signed-in user', async (t) => {
  const expectedQueries = [];
  t.mock.method(pool, 'query', async (sql, values) => {
    assert.ok(expectedQueries.length, 'Unexpected database query');
    return expectedQueries.shift()(sql, values);
  });
  const app = express();
  app.use(express.json());
  app.use('/api/availability', (req, _res, next) => {
    // Authentication is isolated here; production still uses requireAuth.
    req.userId = Number(req.headers['x-test-user'] ?? 17);
    next();
  }, availabilityRoutes);
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: error.message }));
  const server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  const base = `http://127.0.0.1:${server.address().port}/api/availability`;
  async function call(method, path = '', body, user = 17) {
    const response = await fetch(base + path, { method, headers: {
      'Content-Type': 'application/json', 'X-Test-User': String(user),
    }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, data: await response.json() };
  }
  const payload = { name: 'Gym', category: 'other', start_time: '2026-12-03T02:00:00.000Z',
    end_time: '2026-12-03T03:00:00.000Z', is_recurring: true, recurrence_rule: 'FREQ=WEEKLY;BYDAY=WE' };
  const row = { id: 42, ...payload, buffer_before_minutes: 0, buffer_after_minutes: 0 };
  try {
    expectedQueries.push((sql, values) => {
      assert.match(sql, /INSERT INTO availability_blocks/);
      assert.deepEqual(values, [17, payload.name, payload.category, payload.start_time, payload.end_time, true, payload.recurrence_rule, 0, 0]);
      return { rows: [row] };
    });
    assert.deepEqual(await call('POST', '', { ...payload, user_id: 18 }), { status: 201, data: row });

    expectedQueries.push((sql, values) => {
      assert.match(sql, /WHERE user_id = \$1/);
      assert.match(sql, /is_recurring IS TRUE/);
      assert.match(sql, /start_time - buffer_before_minutes/);
      assert.match(sql, /end_time \+ buffer_after_minutes/);
      assert.equal(values[0], 17);
      return { rows: [row] };
    });
    assert.deepEqual(await call('GET'), { status: 200, data: [row] });

    expectedQueries.push((sql, values) => {
      assert.match(sql, /WHERE id = \$1 AND user_id = \$2/);
      assert.deepEqual(values, ['42', 17]);
      return { rows: [{ start_time: row.start_time, end_time: row.end_time }] };
    });
    const updated = { ...row, end_time: '2026-12-03T04:00:00.000Z' };
    expectedQueries.push((sql, values) => {
      assert.match(sql, /UPDATE availability_blocks SET end_time = \$1/);
      assert.match(sql, /AND user_id = \$3/);
      assert.deepEqual(values, [updated.end_time, '42', 17]);
      return { rows: [updated] };
    });
    assert.deepEqual(await call('PATCH', '/42', { end_time: updated.end_time }), { status: 200, data: updated });

    const buffered = { ...updated, buffer_before_minutes: 30, buffer_after_minutes: 60 };
    expectedQueries.push((sql, values) => {
      assert.match(sql, /SET buffer_before_minutes = \$1, buffer_after_minutes = \$2/);
      assert.match(sql, /WHERE id = \$3 AND user_id = \$4/);
      assert.deepEqual(values, [30, 60, '42', 17]);
      return { rows: [buffered] };
    });
    assert.deepEqual(await call('PATCH', '/42', { buffer_before_minutes: 30, buffer_after_minutes: 60 }), { status: 200, data: buffered });
    expectedQueries.push((sql, values) => {
      assert.match(sql, /SET buffer_before_minutes = \$1/);
      assert.deepEqual(values, [0, '42', 17]);
      return { rows: [{ ...buffered, buffer_before_minutes: 0 }] };
    });
    assert.equal((await call('PATCH', '/42', { buffer_before_minutes: 0 })).data.buffer_after_minutes, 60);
    expectedQueries.push((sql, values) => {
      assert.deepEqual(values.slice(-2), [15, 30]);
      return { rows: [{ ...row, buffer_before_minutes: 15, buffer_after_minutes: 30 }] };
    });
    assert.equal((await call('POST', '', { ...payload, buffer_before_minutes: 15, buffer_after_minutes: 30 })).status, 201);
    for (const invalid of [-15, 16, 90, 1.5, null, true, 'bad']) {
      assert.equal((await call('POST', '', { ...payload, buffer_before_minutes: invalid })).status, 400);
      assert.equal((await call('PATCH', '/42', { buffer_after_minutes: invalid })).status, 400);
    }
    expectedQueries.push((_sql, values) => {
      assert.deepEqual(values, [15, '42', 18]);
      return { rows: [] };
    });
    assert.equal((await call('PATCH', '/42', { buffer_before_minutes: 15 }, 18)).status, 404);

    expectedQueries.push((sql, values) => {
      assert.match(sql, /WHERE id = \$1 AND user_id = \$2/);
      assert.deepEqual(values, ['42', 18]);
      return { rowCount: 0 };
    });
    assert.equal((await call('DELETE', '/42', undefined, 18)).status, 404);

    expectedQueries.push((sql, values) => {
      assert.match(sql, /WHERE id = \$1 AND user_id = \$2/);
      assert.deepEqual(values, ['42', 17]);
      return { rowCount: 1 };
    });
    assert.equal((await call('DELETE', '/42')).status, 200);

    assert.equal((await call('POST', '', { ...payload, category: 'unsupported' })).status, 400);
    assert.equal((await call('POST', '', { ...payload, end_time: payload.start_time })).status, 400);
    assert.equal(expectedQueries.length, 0);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await pool.end();
  }
});

import { readFile } from 'node:fs/promises';
import pool from './index.js';
import { withTransaction } from './transaction.js';

// Use the existing server/.env. Never print the connection string or credentials.
try {
  if (!process.env.CONNECTION_STRING) throw new Error('CONNECTION_STRING is missing from server/.env.');
  const sql = await readFile(new URL('./migrations/001_availability_buffers.sql', import.meta.url), 'utf8');
  await withTransaction(async client => {
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '30s'");
    await client.query(sql);
  });
  console.log('Availability buffers are ready. Existing commitment times and saved plans are unchanged.');
} catch (error) {
  console.error(process.env.CONNECTION_STRING
    ? `Database update failed (${error.code || 'connection error'}). No partial update was committed. Check the database connection and retry; do not run schema.sql.`
    : 'CONNECTION_STRING is missing. Run this command from server with your existing .env file.');
  process.exitCode = 1;
} finally {
  await pool.end();
}

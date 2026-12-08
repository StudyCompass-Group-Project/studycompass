import { Router } from "express";
import pool from "../db/index.js";
import { assertCourseOwned } from "../db/ownership.js";
import { validateId } from "../middleware/validateId.js";
import { withTransaction } from "../db/transaction.js";
import { assertAssignmentUnchanged, parseAssignmentDeadline } from "../utils/assignment.js";
import {
  HttpError,
  parseString,
  parseNumber,
  parseId,
  parseDate,
  parseBoolean,
  parseQueryBoolean,
  parseAll,
  buildUpdate,
} from "../utils/validate.js";
 
const router = Router();
router.param("id", validateId);
 
const parsers = {
  course_id: (v) => parseId(v, "course_id", { required: true }),
  title: (v) => parseString(v, "title", { required: true }),
  description: (v) => parseString(v, "description", { max: 10000 }),
  due_date: parseAssignmentDeadline,
  completed: (v) => parseBoolean(v, "completed", { required: true }),
  estimated_hours: (v) => parseNumber(v, "estimated_hours", { min: 0, max: 99.99 }), // NUMERIC(4,2)
};
 
// assignments have no user_id column, so ownership always goes through the course
const ASSIGNMENT_SELECT = `
  SELECT a.id, a.course_id, a.title, a.description, a.due_date, a.completed,
         a.estimated_hours::float AS estimated_hours,
         c.name AS course_name, c.code AS course_code, c.color_code
    FROM assignments a
    JOIN courses c ON c.id = a.course_id`;
 
async function fetchAssignment(id, userId, db = pool, lock = false) {
  const { rows } = await db.query(`${ASSIGNMENT_SELECT} WHERE a.id = $1 AND c.user_id = $2${lock ? ' FOR UPDATE OF a' : ''}`, [
    id,
    userId,
  ]);
  return rows[0] ?? null;
}

async function lockAccount(db, userId, timezone) {
  await db.query("SET LOCAL lock_timeout = '5s'");
  // Use the planner's lock order: account first, then its child records.
  const { rows } = await db.query('SELECT id, timezone FROM users WHERE id = $1 FOR UPDATE', [userId]);
  if (!rows.length) throw new HttpError(404, 'Account not found');
  if (timezone !== undefined && timezone !== rows[0].timezone)
    throw new HttpError(409, 'Your account time zone changed. Reload before saving.');
}

function removeRequested(body) {
  return body.remove_future_sessions === undefined ? false : parseBoolean(body.remove_future_sessions, 'remove_future_sessions', { required: true });
}

async function removeFutureGenerated(db, userId, assignmentId, remove) {
  if (!remove) return [];
  const { rows } = await db.query(`DELETE FROM study_sessions
    WHERE user_id = $1 AND assignment_id = $2
      AND source = 'auto-generated' AND completed IS FALSE AND start_time > statement_timestamp()
    RETURNING id`, [userId, assignmentId]);
  return rows.map(row => row.id);
}
 
// GET /api/assignments?course_id=3&completed=false&from=2026-11-01T00:00:00Z&to=...
router.get("/", async (req, res) => {
  const courseId = parseId(req.query.course_id, "course_id");
  const completed = parseQueryBoolean(req.query.completed, "completed");
  const from = parseDate(req.query.from, "from");
  const to = parseDate(req.query.to, "to");
 
  // "($2 IS NULL OR ...)" makes each filter optional without building SQL by hand
  const { rows } = await pool.query(
    `${ASSIGNMENT_SELECT}
      WHERE c.user_id = $1
        AND ($2::int IS NULL OR a.course_id = $2)
        AND ($3::boolean IS NULL OR a.completed = $3)
        AND ($4::timestamptz IS NULL OR a.due_date >= $4)
        AND ($5::timestamptz IS NULL OR a.due_date <= $5)
      ORDER BY a.due_date ASC, a.id ASC`,
    [req.userId, courseId, completed, from, to]
  );
  res.json(rows);
});
 
// POST /api/assignments
router.post("/", async (req, res) => {
  const data = parseAll(req.body ?? {}, parsers, { completed: false });
  const saved = await withTransaction(async db => {
    await lockAccount(db, req.userId, req.body?.timezone);
    await assertCourseOwned(data.course_id, req.userId, db);
    const { rows } = await db.query(
      `INSERT INTO assignments (course_id, title, description, due_date, completed, estimated_hours)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [data.course_id, data.title, data.description, data.due_date, data.completed, data.estimated_hours]
    );
    return fetchAssignment(rows[0].id, req.userId, db);
  });
  res.status(201).json(saved);
});
 
// GET /api/assignments/:id
router.get("/:id", async (req, res) => {
  const assignment = await fetchAssignment(req.params.id, req.userId);
  if (!assignment) throw new HttpError(404, "Assignment not found");
  res.json(assignment);
});
 
// PATCH /api/assignments/:id   (e.g. { "completed": true } to tick one off)
router.patch("/:id", async (req, res) => {
  const body = req.body ?? {};
  const { setClause, values } = buildUpdate(body, parsers);
  const remove = removeRequested(body);
  const saved = await withTransaction(async db => {
    await lockAccount(db, req.userId, body.timezone);
    const existing = await fetchAssignment(req.params.id, req.userId, db, true);
    if (!existing) throw new HttpError(404, 'Assignment not found');
    assertAssignmentUnchanged(existing, body.expected);
    if (body.course_id !== undefined) await assertCourseOwned(parsers.course_id(body.course_id), req.userId, db);
    const n = values.length;
    const { rowCount } = await db.query(
      `UPDATE assignments SET ${setClause}
        WHERE id = $${n + 1}
          AND course_id IN (SELECT id FROM courses WHERE user_id = $${n + 2})`,
      [...values, req.params.id, req.userId]
    );
    if (rowCount === 0) throw new HttpError(404, "Assignment not found");
    const removed_session_ids = await removeFutureGenerated(db, req.userId, req.params.id, remove);
    return { ...await fetchAssignment(req.params.id, req.userId, db), removed_session_ids };
  });
  res.json(saved);
});
 
// DELETE /api/assignments/:id
router.delete("/:id", async (req, res) => {
  const body = req.body ?? {}, remove = removeRequested(body);
  if (body.confirmed !== undefined && body.confirmed !== true) throw new HttpError(400, 'Confirm assignment deletion.');
  const removed_session_ids = await withTransaction(async db => {
    await lockAccount(db, req.userId, body.timezone);
    const existing = await fetchAssignment(req.params.id, req.userId, db, true);
    if (!existing) throw new HttpError(404, 'Assignment not found');
    assertAssignmentUnchanged(existing, body.expected);
    const removed = await removeFutureGenerated(db, req.userId, req.params.id, remove);
    const { rowCount } = await db.query(
      `DELETE FROM assignments
        WHERE id = $1 AND course_id IN (SELECT id FROM courses WHERE user_id = $2)`,
      [req.params.id, req.userId]
    );
    if (rowCount === 0) throw new HttpError(404, "Assignment not found");
    return removed;
  });
  res.json({ message: "Assignment deleted", removed_session_ids });
});
 
export default router;

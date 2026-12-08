import { HttpError, parseDate } from './validate.js';

export function parseAssignmentDeadline(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value))
    throw new HttpError(400, 'due_date must include a date, time, and UTC offset.');
  const day = value.slice(0, 10), midnight = Date.parse(day + 'T00:00:00Z');
  if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== day)
    throw new HttpError(400, 'due_date must contain a real calendar date.');
  if (!/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?$/.test(value.slice(11).replace(/(?:Z|[+-]\d{2}:\d{2})$/, '')))
    throw new HttpError(400, 'due_date must contain a valid time.');
  return parseDate(value, 'due_date', { required: true });
}

// Compare only editable fields, in a stable order. An editor opened in another
// tab must not overwrite a newer change. Older API clients may omit expected.
export function assignmentSnapshot(row) {
  return { course_id: row.course_id, title: row.title, description: row.description ?? null,
    due_date: new Date(row.due_date).toISOString(), completed: row.completed === true,
    estimated_hours: row.estimated_hours == null ? null : Number(row.estimated_hours) };
}

export function assertAssignmentUnchanged(row, expected) {
  if (expected === undefined) return;
  if (!expected || typeof expected !== 'object' || Array.isArray(expected)
    || !Number.isSafeInteger(expected.course_id) || expected.course_id < 1
    || typeof expected.title !== 'string' || !('description' in expected)
    || (expected.description !== null && typeof expected.description !== 'string')
    || typeof expected.completed !== 'boolean' || !('estimated_hours' in expected)
    || (expected.estimated_hours !== null && (!Number.isFinite(expected.estimated_hours) || expected.estimated_hours < 0)))
    throw new HttpError(400, 'The original assignment snapshot is invalid. Reload the assignment.');
  parseAssignmentDeadline(expected.due_date);
  if (JSON.stringify(assignmentSnapshot(row)) !== JSON.stringify(assignmentSnapshot(expected)))
    throw new HttpError(409, 'This assignment changed in another tab. Reload it before saving or deleting.');
}

import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { buildBusyIntervals, computeFreeSlots, validatePlan } from '../utils/schedule.js';
import { HttpError, parseInteger, parseTime, parseBoolean } from '../utils/validate.js';

export const MIN_MINUTES = 30;
const MIN = 60000, DAY = 86400000;
const audience = 'study-plan-preview-v1';

export function planOptions(body) {
  const options = {
    days: parseInteger(body.days, 'days', { min: 1, max: 28 }) ?? 14,
    day_start: parseTime(body.day_start ?? '08:00', 'day_start'),
    day_end: parseTime(body.day_end ?? '22:00', 'day_end'),
    max_session_minutes: parseInteger(body.max_session_minutes, 'max_session_minutes', { min: 30, max: 240 }) ?? 120,
    replace: parseBoolean(body.replace, 'replace') ?? true,
  };
  if (options.day_end <= options.day_start) throw new HttpError(400, 'Choose a daily study end time after the start time.');
  return options;
}

// On apply, parent FOR UPDATE locks block new child inserts through existing
// foreign keys. Lock all current child rows too, including rows outside the
// window that another tab could move into it. Locks are held only while saving,
// never while Gemini runs. No migration or app-wide table lock is needed.
export async function readPlanningState(db, userId, lock = false) {
  const suffix = table => lock ? ` FOR UPDATE OF ${table}` : '';
  const { rows: users } = await db.query(`SELECT u.id, u.timezone FROM users u WHERE u.id = $1${suffix('u')}`, [userId]);
  if (!users.length) throw new HttpError(404, 'Account not found.');
  const { rows: courses } = await db.query(`SELECT c.id, c.name FROM courses c WHERE c.user_id = $1 ORDER BY c.id${suffix('c')}`, [userId]);
  const { rows: assignments } = await db.query(`SELECT a.id, a.course_id, a.title, a.description, a.due_date, a.completed,
      a.estimated_hours::float AS estimated_hours
    FROM assignments a JOIN courses c ON c.id = a.course_id WHERE c.user_id = $1 ORDER BY a.id${suffix('a')}`, [userId]);
  const { rows: blocks } = await db.query(`SELECT b.id, b.name, b.start_time, b.end_time, b.is_recurring, b.recurrence_rule,
      b.buffer_before_minutes, b.buffer_after_minutes
    FROM availability_blocks b WHERE b.user_id = $1 ORDER BY b.id${suffix('b')}`, [userId]);
  const { rows: classes } = await db.query(`SELECT cs.id, cs.course_id, cs.day_of_week, cs.start_time, cs.end_time
    FROM course_schedules cs JOIN courses c ON c.id = cs.course_id WHERE c.user_id = $1 ORDER BY cs.id${suffix('cs')}`, [userId]);
  const { rows: sessions } = await db.query(`SELECT ss.id, ss.course_id, ss.assignment_id, ss.title, ss.start_time, ss.end_time, ss.completed, ss.source
    FROM study_sessions ss WHERE ss.user_id = $1 ORDER BY ss.id${suffix('ss')}`, [userId]);
  return { timezone: users[0].timezone || 'UTC', courses, assignments, blocks, classes, sessions };
}

export const stateFingerprint = state => createHash('sha256').update(JSON.stringify(state)).digest('hex');

export function planningContext(state, options, start) {
  for (const block of state.blocks) {
    if (['buffer_before_minutes', 'buffer_after_minutes'].some(field => block[field] !== undefined && ![0, 15, 30, 60].includes(block[field])))
      throw new HttpError(409, 'A saved commitment has an invalid transition buffer. Edit its buffer before planning.');
  }
  for (const row of [...state.blocks, ...state.sessions]) {
    if (!Number.isFinite(Date.parse(row.start_time)) || !Number.isFinite(Date.parse(row.end_time)) || new Date(row.end_time) <= new Date(row.start_time))
      throw new HttpError(409, 'A saved time block or study session has an invalid time range. Correct it before planning.');
  }
  for (const row of state.classes) {
    if (!['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].includes(row.day_of_week)
      || !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(row.start_time)
      || !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(row.end_time) || row.end_time <= row.start_time)
      throw new HttpError(409, 'A saved class meeting has an invalid day or time range. Correct it before planning.');
  }
  const end = new Date(start.getTime() + options.days * DAY);
  const allUpcoming = state.assignments.filter(a => !a.completed && new Date(a.due_date) > start && new Date(a.due_date) <= end)
    .sort((a, b) => new Date(a.due_date) - new Date(b.due_date) || a.id - b.id);
  const upcoming = allUpcoming.slice(0, 50);
  const ids = new Set(upcoming.map(a => a.id));
  // Keep sessions for assignments outside this request, manual sessions,
  // completed sessions, and anything already in progress.
  const replaced = state.sessions.filter(s => options.replace && ids.has(s.assignment_id) && s.source === 'auto-generated'
    && !s.completed && new Date(s.start_time) >= start && new Date(s.start_time) < end);
  const replacedIds = new Set(replaced.map(s => s.id));
  const kept = state.sessions.filter(s => !replacedIds.has(s.id));
  const courses = new Map(state.courses.map(c => [c.id, c]));
  const work = upcoming.map(a => {
    const estimated = a.estimated_hours ?? 2;
    if (!Number.isFinite(estimated) || estimated < 0) throw new HttpError(409, 'An assignment has an invalid study-time estimate. Reload and correct it first.');
    const credited = kept.filter(s => s.assignment_id === a.id && (s.completed || (new Date(s.end_time) > start && new Date(s.end_time) <= new Date(a.due_date))))
      .reduce((sum, s) => sum + Math.max(0, new Date(s.end_time) - new Date(s.start_time)) / MIN, 0);
    return { assignment_id: a.id, course_id: a.course_id, title: a.title, course_name: courses.get(a.course_id)?.name || '',
      due_date: new Date(a.due_date).toISOString(), estimated_hours: estimated, default_estimate: a.estimated_hours == null,
      credited_minutes: Math.round(credited), needed_minutes: Math.max(0, Math.ceil(estimated * 60 - credited)) };
  });
  let busy, warnings;
  try { ({ busy, warnings } = buildBusyIntervals({ blocks: state.blocks, classSchedules: state.classes, sessions: kept,
    rangeStart: start, rangeEnd: end, tz: state.timezone })); }
  catch { throw new HttpError(409, 'A saved commitment crosses an ambiguous or missing clock time. Adjust its hours or the planning window before generating a plan.'); }
  if (warnings.length) throw new HttpError(409, `Some blocked-time recurrence cannot be respected. Correct it before planning. ${warnings.join(' ')}`);
  let slots;
  try { slots = computeFreeSlots({ now: start, days: options.days, tz: state.timezone,
    dayStart: options.day_start, dayEnd: options.day_end, busy, minMinutes: MIN_MINUTES }); }
  catch { throw new HttpError(400, 'The daily study window crosses an ambiguous or missing clock time. Choose different hours for this planning window.'); }
  return { start, end, options, work, slots, replaced, kept,
    warnings: allUpcoming.length > 50 ? [`Only the 50 earliest upcoming assignments are included; ${allUpcoming.length - 50} more remain outside this preview.`] : [] };
}

export function checkProposals(proposed, context, now) {
  const eligible = context.work.filter(a => a.needed_minutes > 0);
  const byId = new Map(eligible.map(a => [a.assignment_id, a]));
  const { accepted: valid, rejected } = validatePlan(proposed, context.slots, {
    minMinutes: MIN_MINUTES, maxMinutes: context.options.max_session_minutes,
    dueMsByAssignment: new Map(eligible.map(a => [a.assignment_id, Date.parse(a.due_date)])),
  });
  const allocated = new Map(), accepted = [];
  for (const p of valid) {
    const minutes = (p.end - p.start) / MIN;
    const total = (allocated.get(p.assignment_id) || 0) + minutes;
    if (p.start < now.getTime() || p.start % MIN || p.end % MIN) { rejected.push({ ...p, reason: 'time elapsed or not a whole-minute interval' }); continue; }
    if (total > byId.get(p.assignment_id).needed_minutes) { rejected.push({ ...p, reason: 'exceeds remaining study estimate' }); continue; }
    allocated.set(p.assignment_id, total);
    const a = byId.get(p.assignment_id);
    accepted.push({ course_id: a.course_id, assignment_id: a.assignment_id,
      title: (typeof p.title === 'string' && p.title.trim() ? p.title.trim() : `Study: ${a.title}`).slice(0, 255),
      start_time: new Date(p.start).toISOString(), end_time: new Date(p.end).toISOString() });
  }
  const coverage = context.work.map(a => ({ ...a, scheduled_minutes: allocated.get(a.assignment_id) || 0,
    remaining_minutes: Math.max(0, a.needed_minutes - (allocated.get(a.assignment_id) || 0)) }));
  return { sessions: accepted, coverage, rejected_count: rejected.length,
    rejected: rejected.slice(0, 20).map(p => ({ assignment_id: p.assignment_id, reason: p.reason })) };
}

export function signPreview(payload, secret) {
  if (!secret) throw new HttpError(503, 'Planning is not configured on the server.');
  const encoded = Buffer.from(JSON.stringify({ ...payload, audience })).toString('base64url');
  const signature = createHmac('sha256', secret).update(`${audience}.${encoded}`).digest('base64url');
  return `${encoded}.${signature}`;
}

export function readPreview(token, userId, secret, now) {
  if (!secret) throw new HttpError(503, 'Planning is not configured on the server.');
  if (typeof token !== 'string' || token.length > 250000) throw new HttpError(400, 'Generate a new plan preview before saving.');
  const [encoded, signature, extra] = token.split('.');
  const expected = createHmac('sha256', secret).update(`${audience}.${encoded}`).digest();
  const received = Buffer.from(signature || '', 'base64url');
  if (extra || received.length !== expected.length || !timingSafeEqual(received, expected)) throw new HttpError(400, 'The plan preview is invalid. Generate a new preview.');
  let payload;
  try { payload = JSON.parse(Buffer.from(encoded, 'base64url').toString()); } catch { throw new HttpError(400, 'The plan preview is invalid.'); }
  if (payload.audience !== audience || payload.owner !== userId) throw new HttpError(403, 'This preview belongs to a different account.');
  if (!Number.isFinite(payload.expires) || payload.expires <= now.getTime()) throw new HttpError(409, 'This plan preview expired. Generate a fresh preview.');
  if (!Array.isArray(payload.sessions) || !payload.sessions.length || payload.sessions.length > 300) throw new HttpError(400, 'There are no valid sessions to save.');
  return payload;
}

export async function savePreview(client, userId, payload, now) {
  await client.query("SET LOCAL lock_timeout = '5s'");
  const state = await readPlanningState(client, userId, true);
  if (stateFingerprint(state) !== payload.fingerprint) throw new HttpError(409, 'Your coursework, availability, or saved sessions changed since this preview. Reload the calendar and generate a new preview.');
  const context = planningContext(state, payload.options, new Date(payload.start));
  const checked = checkProposals(payload.sessions.map(s => ({ assignment_id: s.assignment_id, title: s.title,
    start: Date.parse(s.start_time), end: Date.parse(s.end_time) })), context, now);
  if (checked.rejected_count || JSON.stringify(checked.sessions) !== JSON.stringify(payload.sessions)) throw new HttpError(409, 'This preview no longer fits your schedule or its first session has already started. Generate a fresh preview.');
  let removed = 0;
  if (context.replaced.length) {
    const result = await client.query(`DELETE FROM study_sessions WHERE user_id = $1 AND id = ANY($2::int[])
      AND source = 'auto-generated' AND completed IS NOT TRUE`, [userId, context.replaced.map(s => s.id)]);
    removed = result.rowCount;
    if (removed !== context.replaced.length) throw new HttpError(409, 'Saved sessions changed. Reload the calendar before planning again.');
  }
  const sessions = [];
  for (const s of checked.sessions) {
    const { rows } = await client.query(`INSERT INTO study_sessions
      (user_id, course_id, assignment_id, title, start_time, end_time, completed, source)
      VALUES ($1, $2, $3, $4, $5, $6, FALSE, 'auto-generated')
      RETURNING id, course_id, assignment_id, title, start_time, end_time, completed, source`,
    [userId, s.course_id, s.assignment_id, s.title, s.start_time, s.end_time]);
    sessions.push(rows[0]);
  }
  return { sessions, replaced_previous: removed };
}

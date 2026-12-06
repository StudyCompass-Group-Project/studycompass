import { Router } from 'express';
import pool from '../db/index.js';
import { withTransaction } from '../db/transaction.js';
import { consumeAiQuota } from '../utils/aiQuota.js';
import { generateStudyPlan } from '../services/gemini.js';
import { HttpError, parseBoolean } from '../utils/validate.js';
import { MIN_MINUTES, planOptions, readPlanningState, stateFingerprint, planningContext,
  checkProposals, signPreview, readPreview, savePreview } from '../services/studyPlanner.js';

// Dependency seams let route tests exercise planning without API keys or live AI.
export function createStudyPlanRouter({ generate = generateStudyPlan, quota = consumeAiQuota,
  clock = () => new Date(), secret = () => process.env.JWT_SECRET } = {}) {
  const router = Router();
  router.post('/generate', async (req, res) => {
    const body = req.body ?? {};
    const options = planOptions(body);
    const dryRun = parseBoolean(body.dry_run, 'dry_run') ?? false;
    const now = clock();
    const state = await readPlanningState(pool, req.userId);
    if (body.timezone !== undefined && body.timezone !== state.timezone) throw new HttpError(409, 'Your account time zone changed. Reload before planning.');
    const context = planningContext(state, options, now);
    const todo = context.work.filter(a => a.needed_minutes > 0);
    let proposed = [], notes = null, message = '';
    if (!todo.length) message = 'Nothing to plan: no upcoming unfinished assignments in this window need more study time.';
    else if (!context.slots.length) message = 'No free time found. Try a wider daily study window or review your blocked hours.';
    else {
      // Check configuration before consuming quota. No PDF/image extraction runs.
      signPreview({}, secret());
      quota(req.userId);
      const output = await generate({
        assignments: todo.map(a => ({ assignment_id: a.assignment_id, title: a.title, course: a.course_name,
          due: new Date(a.due_date), hours_needed: a.needed_minutes / 60,
          description: state.assignments.find(row => row.id === a.assignment_id)?.description })),
        slots: context.slots, timezone: state.timezone, now,
        minSessionMinutes: MIN_MINUTES, maxSessionMinutes: options.max_session_minutes,
      });
      proposed = output.proposed; notes = output.notes;
    }
    if (!Array.isArray(proposed)) throw new HttpError(502, 'The planner returned an unreadable proposal. Your saved sessions are unchanged.');
    const checked = checkProposals(proposed, context, clock());
    if (!message && !checked.sessions.length) message = 'No usable sessions were proposed. Your saved plan is unchanged; check the remaining work below and try again.';
    const expires = clock().getTime() + 15 * 60000;
    const payload = { owner: req.userId, fingerprint: stateFingerprint(state), start: now.toISOString(),
      options, sessions: checked.sessions, expires };
    const summary = { ...checked, timezone: state.timezone, range_start: now.toISOString(), range_end: context.end.toISOString(),
      notes, message, warnings: context.warnings, options, assignments_planned: checked.coverage.filter(a => a.scheduled_minutes > 0).length,
      free_slots_considered: context.slots.length,
      replacements: checked.sessions.length ? context.replaced : [], expires_at: new Date(expires).toISOString() };
    if (dryRun) return res.json({ ...summary, dry_run: true, preview_token: checked.sessions.length ? signPreview(payload, secret()) : null });
    // Preserve the coworkers' direct-generate API for existing clients. The new
    // frontend always previews, then explicitly applies its exact signed proposal.
    if (!checked.sessions.length) return res.json({ ...summary, sessions: [] });
    const saved = await withTransaction(client => savePreview(client, req.userId, payload, clock()));
    res.status(201).json({ ...summary, ...saved });
  });
  router.post('/apply', async (req, res) => {
    if (req.body?.confirmed !== true) throw new HttpError(400, 'Confirm the displayed study plan before saving.');
    const payload = readPreview(req.body.preview_token, req.userId, secret(), clock());
    const saved = await withTransaction(client => savePreview(client, req.userId, payload, clock()));
    res.status(201).json(saved);
  });
  return router;
}
export default createStudyPlanRouter();

# Local release integration

Branch: `release/local-v0.1.0`.

This checkpoint combines the team's server and onboarding work. Authentication,
study availability, approved syllabus reviews, courses, assignment deadlines, and
study sessions now use the existing backend and Neon database. The calendar and
course cards read saved records. The study planner previews sessions, saves the
approved proposal, and supports session completion. Assignment creation, editing,
completion, reopening, and confirmed deletion are now available from Courses and
the calendar. The official release tag waits for the complete laptop workflow check.
External calendar sync, advanced dependency scheduling, and visual extraction are
deferred. Settings now saves profile edits and links to availability. Theme
switching, notifications, calendar integrations, and additional account controls
are clearly marked as coming soon.

## Run locally

With a clean working tree, from the repository root:

```sh
git switch release/local-v0.1.0
git pull --ff-only origin release/local-v0.1.0
```

Keep your working `server/.env`. The backend reads `CONNECTION_STRING` for the
existing Neon database, plus `JWT_SECRET`, `PORT=5000`,
`CLIENT_URL=http://localhost:5173`, and `NODE_ENV=development`. Keep the existing
Gemini settings for study planning. Keep that environment file. This checkpoint
adds two buffer columns through the migration below; do not run the full
`schema.sql` against the existing database.

Use the working Node 24 installation. Run each process in a separate terminal,
starting from the repository root. Restart the backend as well as the frontend
after pulling this checkpoint. Stop the backend before running the migration.

```sh
cd server
npm ci
npm run db:migrate
npm run dev
```

```sh
cd client
npm ci
npm run dev
```

Open `http://localhost:5173`. Vite proxies relative `/api` requests to the backend
at `http://localhost:5000`. If 5173 is occupied, stop the older frontend process
before retrying. Use localhost consistently instead of mixing it with 127.0.0.1.
For a local built-bundle check, `npm run build` then `npm run preview` from
`client` uses the same proxy. Keep the backend in development mode. This is
local setup, not a hosted deployment configuration.

`npm run db:migrate` uses the existing server connection string and runs
`server/db/migrations/001_availability_buffers.sql` in one transaction. It adds
`buffer_before_minutes` and `buffer_after_minutes`, both integer, non-null,
default 0, restricted to 0/15/30/60. Existing commitments keep their times;
courses, assignments, and sessions are untouched. It is safe to rerun. Lock and
statement timeouts prevent waiting indefinitely for an active database transaction.
If the command fails, resolve its error before starting the new backend. The
backend also checks these columns at startup and explains when migration is needed.

## Authentication

The frontend uses the team's `/api/auth/register`, `/login`, `/me`, and
`/logout` routes. Registration logs in separately, and /me confirms the cookie
before opening the workspace. Reload restores the session. Only an explicit
401 signs the user out; network failures show an error and retry action.

Sign-out is available on all pages. A failed logout retains the session and
shows an error. The server's HttpOnly cookie lasts up to seven days; the client
does not write passwords or tokens to browser storage. Password reset remains
unavailable. A PowerShell `-WebSession` does not sign the browser in.

## Saved availability

- Startup reads `GET /api/settings` for the authenticated account and time zone,
  and `GET /api/availability` for its saved blocks. A load failure is not shown
  as an empty schedule.
- Add, edit, and remove use the existing `POST /api/availability`,
  `PATCH /api/availability/:id`, and `DELETE /api/availability/:id` routes.
  They update one record at a time, keeping the returned database ID. The server
  continues enforcing user ownership in every query.
- New accounts with UTC and no blocks are prompted to choose a time zone before
  adding a commitment. The device's zone is suggested. Confirming uses the
  existing `PATCH /api/settings` with only `timezone`. To keep UTC, enter UTC
  and confirm it. This control is offered only while the saved block list is empty;
  existing blocks are not silently reinterpreted when signing in elsewhere.
- Weekly blocks store selected weekdays and a first occurrence on or after the
  chosen start date. One-time and overnight blocks retain their local dates and
  times in the account's zone. The calendar shows that zone explicitly.
- Each commitment has independent before/after transition buffers of 0, 15, 30,
  or 60 minutes. The UI starts new entries at 15 on each side; existing records
  and older API clients default to 0. Editing a block preserves its values.
  The API returns both buffers and PATCH changes only supplied fields.
- Calendar events preserve the original commitment times and show lighter buffer
  segments. Weekly totals include buffers and merge overlaps. The planner expands
  each occurrence by the selected elapsed minutes before subtracting busy time,
  including overnight shifts and daylight-saving changes. A Friday 09:00–12:00
  block with 30 minutes on each side keeps 08:30–12:30 free.
- Buffer edits never move saved sessions. Calendar conflicts include buffers and
  link to the planner. Generate a new preview with replacement enabled when you
  want to reschedule existing generated sessions; review and approve it to save.
  A change to either buffer invalidates an older preview on the server.
- Existing daily rules, weekly rules, and weekly rules without BYDAY can load.
  Unsupported recurrence constraints, full-day/multi-day rows, or malformed
  records show an error rather than silently dropping them or marking time free.
- The form rejects a nonexistent or ambiguous clock time on the first occurrence
  date instead of silently shifting it. The backend planner now reconstructs
  recurring local start AND end times, so overnight shifts remain correct across
  daylight-saving changes instead of reusing a fixed UTC duration.
- The Other category maps to `other`, an additive option on the existing route.
  All previous category spellings remain supported. No new table is needed.
- During a save, duplicate actions and sign-out are disabled. A network failure
  might happen after a write committed, so uncertain results require reloading
  saved availability before another write. Reloading clears the form and shows
  the server's records; the client never automatically repeats a POST.
- Continuing with no blocks is allowed. The API derives availability completion
  from actual rows, so its count stays zero after an empty-schedule skip.
  Only the skip navigation is remembered in this tab.
- Earlier tab-local preview blocks are not automatically uploaded or deleted.
  When readable, they appear under Earlier preview blocks for reference.
  Re-enter any wanted records to save them to the account.

## Saved syllabus reviews and coursework

- Select a PDF, PNG, or JPG, then choose **Enter syllabus details** for an empty
  manual form or **Try sample data** for labeled examples. File bytes stay on the
  device. No visual LLM request is made by either frontend path.
- Unapproved edits are cached in sessionStorage under the signed-in user ID.
  They survive refresh in the same tab, but are not guaranteed to survive closing
  it. Re-select the matching source file to preview it after a refresh.
- **Confirm & open calendar** sends the reviewed metadata to the additive
  `POST /api/syllabi/manual` route, then reuses the team's existing
  `POST /api/syllabi/:id/apply` transaction to create the course and assignments.
  The original AI upload route and extracted-syllabus apply contract remain
  available for later integration; the frontend does not call the AI upload.
- Course topics, notes, deadline kinds, source metadata, sample labels, and links
  to assignment IDs are stored in the existing `syllabi.parsed_metadata` JSONB.
  No table or migration is needed. Unknown credit hours remain null.
- Dates and times use the account time zone. When the syllabus gives no time,
  the user must explicitly choose a **planning cutoff**. The assignment's required
  timestamp uses that cutoff, while the review and calendar preserve the unknown
  source due time. A changed account zone does not move the original date-only
  deadline; its cutoff instant is displayed in the current account zone.
- Each draft has a stable ID. A transaction-scoped advisory lock deduplicates
  preparation by account and draft; the existing conditional apply claim prevents
  repeated approval from creating another course. No POST is automatically retried.
  A failed apply rolls back the course, assignments, metadata, and applied status.
- An uncertain save requires **Reload saved coursework**. If approval completed,
  the saved records are loaded; otherwise the pending review can be resumed.
  A browser-cache failure after a confirmed database save does not undo success.
- Startup and approval read `GET /api/courses`, `/api/assignments`, and
  `/api/syllabi?include_parsed=true`. Assignment edits, completion, and deletions
  made through existing backend routes take precedence over review snapshots.
  Earlier non-manual coursework also displays from these real endpoints.
- My Courses shows saved courses and real deadline counts. Search, work-status
  filters, course details, and **View on calendar** work with these records.
  Study-time estimates are editable in Study Plan and in the shared assignment
  editor. Course cards provide Add assignment and an expandable All assignments
  list, including completed work that can be reopened.
- Earlier approved tab-local previews are kept under **Earlier local preview**
  on the upload page. Choose **Review & save**, review the fields and cutoffs, and
  approve to save one to the account. They are not silently migrated or deleted.

## Assignment controls

- **Add assignment** is available on each course card and above the calendar.
  A saved course is required. Click an assignment title in Courses or a deadline
  on the calendar to open the same editor. A linked study session also offers
  **Open assignment**. Completed assignments remain accessible in All assignments.
- Edit title, description/notes, due date/time, and total estimated study hours.
  Times use the account's saved zone. New or changed deadlines require an explicit
  date and time; impossible dates and ambiguous/missing daylight-saving times are
  rejected. Editing other fields preserves an existing syllabus deadline whose
  due time was unspecified, including its original planning cutoff.
- The editor uses the team's existing POST/PATCH/DELETE assignment routes.
  Every write checks the signed-in account and time zone, reloads persisted
  coursework, and verifies the result before reporting success. Pending actions
  disable repeat submissions. An uncertain response requires reload, not a retry
  that might duplicate an assignment.
- PATCH and DELETE send the original editable fields. The server locks the
  account and assignment in a transaction and rejects stale editors with 409.
  Older API callers may omit this snapshot. Course ownership is still required.
- Completion updates course progress and excludes the assignment from new plan
  previews. Reopening makes it eligible again. Neither operation invents study
  sessions or discards completed study history.
- Complete and delete open a confirmation view. The optional cleanup removes only
  this account's future, unfinished, automatically generated sessions linked to
  this assignment. The choice defaults on when eligible sessions are displayed;
  uncheck it to keep them. The same choice is available when editing an assignment
  with linked sessions. Exact eligible times are listed for review. The server
  checks eligibility again at deletion time, keeping sessions that have started.
- Cleanup and the assignment change commit together or roll back together.
  Manual, completed, past, and already-started sessions are retained. On assignment
  deletion the existing foreign key detaches retained sessions, so they stay as
  standalone study time/history. Assignment deletion itself cannot be undone.
- Saved sessions are not automatically moved by a deadline edit. The calendar
  flags unfinished sessions that now end after the due time, or whose assignment
  is completed. Remove eligible generated sessions from the editor and preview a
  fresh plan as needed. Assignment writes discard the open client preview, and
  server checks reject older signed previews after assignment changes.
- Existing assignments stay in their current course in this editor. Course
  editing/deletion and direct editing of study-session times are outside this
  checkpoint. No new database migration or dependency is needed for these controls.

## Saved study plans

- Open **Study Plan** from the calendar or navigation. Review each unfinished
  assignment's total study-time estimate and save any changes. A blank estimate
  explicitly uses 2 hours; zero means no study time is required. Estimate edits
  use the existing `PATCH /api/assignments/:id` route and survive refresh.
- Choose 1–28 days ahead, daily start/end hours in the account time zone, and a
  maximum session length of 30–240 minutes. Sessions are at least 30 minutes.
  Only unfinished assignments due in this horizon are considered, earliest first,
  up to 50. The preview reports any omitted assignments and unscheduled time.
  Work shorter than the minimum session length may remain unscheduled.
- The frontend calls the team's `POST /api/study-plan/generate` with
  `dry_run: true`. It reuses their Gemini text-planning service and the existing
  server free-slot and validation logic. Visual syllabus extraction stays outside
  this flow. The existing `GEMINI_API_KEY`, `GEMINI_MODEL`, and optional fallback
  configuration are used; no client-side key or environment-file change is needed.
- Planning avoids blocked time with transition buffers, class meetings, and kept study sessions. Completed
  work and future/in-progress saved sessions count toward an estimate. Past sessions
  that were never marked complete do not count as work done. Unsupported recurrence
  and ambiguous/missing clock times stop planning instead of silently freeing time.
- Default mode keeps the existing plan and schedules remaining work. Optional
  replacement affects only upcoming, unfinished, automatically generated sessions
  for the assignments considered in this window. Manual, completed, in-progress,
  and other-assignment sessions are kept. The preview lists every affected session.
- The preview shows proposed times, coverage by assignment, remaining work, and
  rejected suggestions. Partial plans are explicitly labeled. Nothing is saved
  until the user confirms the proposal and any replacements.
- The additive `POST /api/study-plan/apply` accepts the server-signed preview.
  It never calls Gemini again. Previews belong to one account, expire in 15 minutes,
  and use the existing server JWT secret for signing with a separate token format.
  A changed assignment, availability entry, class, time zone, or session invalidates
  the preview. Elapsed sessions also require a fresh preview.
- Saving re-reads and locks the account's planning records in one transaction,
  validates the exact sessions again, deletes only the listed replacements, and
  inserts the new sessions. Failures roll back replacements and inserts together.
  A replayed preview is rejected after the first save changes the snapshot. An
  uncertain response requires reloading saved sessions, never automatic POST retry.
- `GET /api/study-sessions` supplies real sessions to the calendar and weekly focus
  totals. Sessions spanning midnight are displayed in daily segments with one saved
  identity; elapsed hours remain correct through clock changes. Select a session
  to mark it completed/unfinished using the existing PATCH route.
- Generating can be cancelled. Cancellation only dismisses a read-only preview;
  an already-started provider call may still count against the server's AI quota.
  Missing AI configuration, quota limits, network failures, or no usable free time
  show feedback without changing saved sessions.
- The original direct-generation API remains available for existing callers. The
  release UI always uses preview followed by explicit approval. The buffer-column
  migration above is required; no additional dependency is included.

## Routes

| Route | Current behavior |
| --- | --- |
| `#/login` | Real registration, login, session restoration, and logout |
| `#/onboarding-study-availability` | Load, add, edit, and remove account-backed blocked time |
| `#/syllabus-upload` | Select a file, start manual/sample review, or resume a pending review |
| `#/syllabus-review` | Edit course details and deadlines, then explicitly approve to the account |
| `#/calendar-dashboard` | Saved availability/deadlines/sessions; assignment editor and session completion |
| `#/courses` | Course cards, progress, search/filters, assignment controls, and calendar navigation |
| `#/study-plan` | Save study-time estimates, preview a plan, inspect coverage/replacements, and approve |
| `#/settings` | Saved username/email editing, account time zone, availability shortcut, help, and labeled future features |

Entry routing uses saved availability, pending/local drafts, and saved courses.
The separate onboarding status endpoint derives progress from these database rows.

## Settings

- Account details load from the team's existing `GET /api/settings` route.
  **Save profile** uses `PATCH /api/settings/profile`, sending only changed
  username/email fields. Email is trimmed and normalized to lowercase; the
  backend still checks validity and duplicate names/addresses.
- A confirmed save updates the shared signed-in identity without remounting
  coursework or discarding an in-progress syllabus draft. Refresh and sign-in
  restore the updated identity from the existing authentication routes.
- The client checks the signed-in account before writing and detects edits to
  the same fields already visible in another tab. This preflight check is not
  an atomic server-side concurrency lock. An expired/switched account returns to
  sign-in. Duplicate-name errors keep the form editable; an uncertain network or
  server result requires **Reload saved profile** before further edits.
- Sign-out and other workspace saves are disabled during a profile write. The
  shared save handler survives page navigation, so a completed edit still updates
  the account identity if the user leaves Settings while the request is pending.
- The time zone comes from the same saved availability state used by the calendar
  and planner. **Edit availability** opens the existing blocked-time/buffer page;
  Settings does not reinterpret existing commitments or move saved study sessions.
- Light is the current appearance. Dark/system themes, notifications, external
  calendar sync, password changes, and two-factor authentication controls are
  coming soon. No notification settings are saved or reminders sent. There are
  no sample connected calendars, GPA, student IDs, storage figures, or enabled-2FA
  claims. The demo badge does not claim an official release has been published.
- No database migration, new dependency, or environment change is needed for
  this Settings update.

## Laptop check: Settings

1. Open Settings and confirm your real username, email, and saved time zone.
   Verify the help links and **Edit availability** go to the existing pages.
2. On a test account, edit the username and save. The header, sidebar, and account
   card should update immediately. Navigate to Courses and back; refresh and
   confirm the change remains. Coursework and availability must remain intact.
3. Edit the email, save, sign out, and sign in using the new email. Use the new
   username as well if testing both login identifiers. Keep the original values
   if you want to restore the test account afterward.
4. Try an invalid email/username and a username already used by another test
   account. Expect a useful error, preserved form values, and no success notice.
   **Cancel edits** should restore the last confirmed profile.
5. Stop the backend before saving a different valid username. Expect an error
   and no success notice. Restart the backend and reload the saved profile to
   confirm the actual values before editing again.
6. Confirm the unfinished theme/reminder controls are disabled and each calendar
   says **Not connected · Coming soon**. These controls must not imply that themes,
   reminders, or sync are active. Check the page at a narrow/mobile width too.

## Check on the laptop

1. Sign in and open Study Availability. With a fresh account, confirm your time
   zone (for example America/Los_Angeles) before adding blocks.
2. Add a recurring block on two weekdays, with a start date this week or next.
   Add a one-time block, then an overnight block such as 11 PM–2 AM.
3. Refresh and confirm all three are still listed with the same dates and hours.
   Open the calendar and check the appropriate week, including the overnight
   block's following-day segment.
4. Edit one block's title and time; refresh to confirm the edit. Remove one block,
   confirm the deletion, and refresh again.
5. Sign out, close the tab, reopen the app, and sign in as the same account.
   The remaining availability should load. Test in another browser too if useful.
6. Sign in as a second test account. It must not display the first account's blocks.
7. To inspect onboarding progress for the same browser account, open
   `http://localhost:5173/api/onboarding/status`. With at least one saved block
   and no database coursework, expect availability.done=true, a positive count,
   and next_step="syllabus".
8. Stop the backend and attempt an edit. The form must not claim success.
   Restart the backend, reload saved availability when prompted, and inspect
   the saved result before trying again.

The user has confirmed time-zone setup, editing, deleting, and refreshing blocked
time. Cross-account and other-browser checks are still useful release checks.

### Syllabus and coursework checkpoint

1. Pull the release branch and restart both processes. Keep the working .env.
2. Sign in, open syllabus upload, select a source file, and choose **Enter syllabus
   details**. Enter a course name/code/term, topics, and notes.
3. Add two future deadlines: one with a known due time, one with its due time blank
   and an explicitly chosen planning cutoff. Check the displayed account zone.
4. Check the confirmation box and approve. Verify both deadlines on the calendar;
   the date-only one should say its due time is not specified and show the cutoff
   in its details. Expand the reviewed syllabus to check topics and notes.
5. Open My Courses. Confirm the real course, two deadlines, search, details, and
   View on calendar. Refresh, sign out/in, and open a new tab to confirm persistence.
6. In a second account, confirm the first account's course and deadlines are absent.
7. Try sample data separately if desired. Its quiz needs a planning cutoff; approval
   creates actual saved sample records, visibly labeled in courses and calendar.
8. Stop the backend before approving another valid review. It must not claim
   success. Restart it and use Reload saved coursework. If a write committed before
   an interrupted response, recover the existing course instead of creating another.
9. Open `http://localhost:5173/api/onboarding/status` in the same browser. After
   approval, expect at least one applied syllabus and syllabus.done=true. The plan
   step remains incomplete until at least one study session is saved.

These checks save real records in Neon. There is no database reset or automatic
migration. Review editing is available before approval; saved assignments can now
be edited or deleted through the shared editor.

The user confirmed approved syllabus, course, and deadline persistence after
refresh and signing out/in before this planning milestone began.

### Planning checkpoint

1. Pull the release branch and restart both processes. Keep the existing .env.
2. Use at least one unfinished assignment due within the next 14 days. Open
   **Study Plan**, set its total estimate to 2 hours, save, and refresh to verify it.
3. Choose a daily window with room around your blocked hours. Leave replacement
   off for the first test. Click **Generate plan preview** and wait for Gemini.
4. Check the session dates, account zone, assignment deadlines/cutoffs, and blocked
   hours. Review unscheduled work if the proposal is partial. Before approval,
   the saved calendar should still contain only the previous sessions.
5. Confirm and choose **Save this plan & open calendar**. Verify the sessions, refresh,
   then sign out/in. They should remain. Select one and mark it complete; refresh
   and check its status and weekly focus total.
6. Generate another preview with replacement on. Confirm the list of sessions
   being replaced. Completed and manual sessions must be retained. Discarding or
   cancelling a preview must leave the saved calendar unchanged.
7. Generate a preview, change blocked time in another tab, then attempt to save
   the old preview. Expect a stale-preview error and no plan replacement. Reload
   saved coursework and generate a fresh preview.
8. Check a second account: it must not display the first account's sessions.
   In the first account, `/api/onboarding/status` should report plan.done=true
   after sessions are saved.
9. If Gemini is unavailable, check the displayed error and server terminal. Saved
   sessions must stay intact. Neither a provider error nor a cancellation should
   claim that a new plan was saved.

## Laptop check: transition buffers

1. Pull this branch, stop the backend, run `npm run db:migrate` from `server`, then
   restart both processes. Existing entries should show zero on each side.
2. Edit the Friday 09:00–12:00 block: select 30 minutes before and 30 after.
   Save. Check the original 09:00–12:00 commitment plus lighter 08:30–09:00 and
   12:00–12:30 buffers. Refresh and sign out/in to verify both values persist.
3. If the 08:00–09:00 session was saved, expect a conflict notice and the same
   session times. Open the planner, enable replacement for upcoming generated
   sessions, generate a new preview, and check that no proposed session enters
   08:30–12:30. Save only after reviewing it, then refresh the calendar.
4. Try zero on just one side, an overnight commitment, and a new entry (defaults
   to 15 on each side). Confirm separate values, correct shading, and persistence.
5. Generate a preview, change only a buffer in another tab, then try saving the
   old preview. It must be rejected without changing the saved plan.

## Laptop check: assignment controls

1. Pull the branch and restart both processes. Keep the working `.env` and the
   buffer migration already applied. This assignment checkpoint adds no migration.
2. In **My Courses**, choose **Add assignment** on a saved course. Create
   `Demo assignment` with a due date a few days ahead, a known time, notes, and
   a 2-hour estimate. Confirm the new count and calendar deadline. Refresh.
3. Open it from Courses and change the title, notes, and estimate. Save, refresh,
   and reopen it. The saved values must match. Try a blank title: it must stay
   in the editor with a validation message and leave the saved record unchanged.
4. Open the deadline from the calendar. Check **Change the due date or time**,
   choose a different future time, and save. The calendar should open the new
   deadline's week. Verify the account zone and refresh. For an existing date-only
   syllabus deadline, editing just its notes must preserve its unspecified time.
5. Generate and save study sessions for the demo assignment. Open its editor,
   choose **Mark completed**, review the cleanup list, and confirm. The course
   progress must update and the selected eligible generated sessions must vanish.
   Completed/manual/already-started sessions must remain. A new preview must omit
   the completed assignment.
6. In **All assignments**, open the completed entry and choose **Mark unfinished**.
   It must return to unfinished work and become eligible for planning. Regenerate
   if needed; reopening alone must not create sessions.
7. Open **Delete assignment**, then **Back to editor** without confirming: the
   assignment must remain. Repeat and confirm deletion, choosing whether to remove
   eligible generated sessions. The deadline and count must update; retained study
   sessions must stay visible. Refresh and sign out/in to confirm persistence.
8. Open one remaining assignment in two tabs. Save a title change in tab A, then
   try saving a different edit from tab B's old editor. It must require reload
   rather than overwrite A. Also try saving an old plan preview after an assignment
   edit; it must be rejected without replacing saved sessions.
9. Check a second account for isolation. Stop the backend before an edit and
   verify that the UI does not claim success. Restart, reload saved coursework,
   and check the stored result before making another change.

## Complete workflow and demo recording

Use one demo account and realistic upcoming deadlines. Keep a second account for
isolation checks. The sample syllabus may contain old dates; edit them during
review or use a manual syllabus with deadlines within the planner's selected range.

1. Start both processes and check `/api/health` through localhost:5173.
2. Sign in; show the saved account time zone and a blocked commitment with buffers.
3. Select a syllabus, enter/review its course and deadlines, and approve it.
   Explain that automatic visual extraction is deferred in this local release.
4. Open Courses, add an assignment, and edit its notes and estimate. Open the same
   deadline from the calendar and change its due time.
5. Preview a study plan, show that commitments and buffers are respected, inspect
   any unscheduled work, and explicitly save it. Verify persistence after refresh.
6. Mark a study session complete. Complete an assignment with the cleanup choice
   visible, show course progress, then reopen it. Delete only a disposable demo
   assignment, showing the confirmation step.
7. Sign out and sign back in to demonstrate that coursework and sessions persist.
8. Complete the cancellation, replacement, stale-preview, and second-account
   checks above before recording. Save the exact tested commit hash with
   `git rev-parse HEAD`. Fix failures before preparing the final release tag.

Record one clean pass after these checks. Keep the already-saved plan available
if the live Gemini request fails; make clear when showing that saved plan. Freeze
feature work for the recording, then publish the tested commit with release notes,
run instructions, and the deferred features listed above.

## Verification

From `client`:

```sh
npm test
npm run lint
npm run build
```

From `server`:

```sh
npm test
```

All 114 frontend tests pass in UTC and America/Los_Angeles. The 26 backend tests
cover availability, daylight-saving recurrence, syllabus approval, planner constraints,
coverage, ownership, preview signatures/expiry, unchanged previews, replay rejection,
and transactional rollback. Buffer regressions cover separate API fields,
zero defaults, validation, exact adjacent endpoints, midnight/week/year crossings,
overlap merging, DST elapsed minutes, and rejection of stale buffer-only previews.
Assignment regressions cover create/edit/complete/reopen/delete, account ownership,
stale editors, explicit due times, selective session cleanup and rollback,
read-back persistence, and invalidation of plan previews after assignment changes.
Service tests use controlled responses and route tests
stub the database and Gemini. No live Neon writes or live provider calls were made.
The tests check lock-query construction, not concurrency against a real PostgreSQL
instance; the live laptop checks above remain necessary.
The additive SQL was reviewed but has not been executed against Neon here.
The production build passes. Lint has one pre-existing set-state-in-effect
warning in SyllabusSource.jsx and no new warnings.

The user verified sign-in, refresh persistence, and sign-out in their browser.
Health, registration, /me, and onboarding status also succeeded against their
local backend and Neon. The user also confirmed availability time-zone setup,
editing, deleting, and refreshing, plus saved syllabus/course/deadline persistence
after refresh and sign-out/in. The user confirmed successful plan generation and
that the transition buffers work. Planner save/completion/replacement, the new
assignment controls, and the complete workflow still need the laptop checks above.
Automated browser interaction was previously blocked by an automatic approval review
usage limit; no visual QA of this checkpoint is claimed.

## Next milestone

Run the complete workflow on the demo laptop, fix any release-blocking failures,
record the demo, then tag the tested commit and publish the official release with
the README run instructions. Do not add calendar sync or advanced dependency
scheduling to this release. Visual extraction, general Settings integration, course
editing/deletion, and direct study-session editing remain deferred. Reconcile the
checked-in schema with the working database separately before documenting a fresh
database installation.

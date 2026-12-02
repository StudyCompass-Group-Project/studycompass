# Local release integration

Branch: `release/local-v0.1.0`.

This checkpoint combines the team's server and onboarding work. Authentication,
study availability, approved syllabus reviews, courses, and assignment deadlines
now use the existing backend and Neon database. The calendar and course cards
read saved records. Study-plan generation and settings controls still need
integration. This is not yet the complete working release.

## Run locally

With a clean working tree, from the repository root:

```sh
git switch release/local-v0.1.0
git pull --ff-only origin release/local-v0.1.0
```

Keep your working `server/.env`. The backend reads `CONNECTION_STRING` for the
existing Neon database, plus `JWT_SECRET`, `PORT=5000`,
`CLIENT_URL=http://localhost:5173`, and `NODE_ENV=development`. Keep the existing
Gemini settings for later work. No migration is included; do not replace a
working environment file or run `schema.sql` against the existing database.

Use the working Node 24 installation. Run each process in a separate terminal,
starting from the repository root. Restart the backend as well as the frontend
after pulling this checkpoint: the backend now accepts manual syllabus reviews.

```sh
cd server
npm ci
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
  Assignment editing/completion controls and plan generation are later milestones.
- Earlier approved tab-local previews are kept under **Earlier local preview**
  on the upload page. Choose **Review & save**, review the fields and cutoffs, and
  approve to save one to the account. They are not silently migrated or deleted.

## Routes

| Route | Current behavior |
| --- | --- |
| `#/login` | Real registration, login, session restoration, and logout |
| `#/onboarding-study-availability` | Load, add, edit, and remove account-backed blocked time |
| `#/syllabus-upload` | Select a file, start manual/sample review, or resume a pending review |
| `#/syllabus-review` | Edit course details and deadlines, then explicitly approve to the account |
| `#/calendar-dashboard` | Saved account availability and assignment deadlines |
| `#/courses` | Real course cards, deadline counts, search, filters, and calendar navigation |
| `#/settings` | Real signed-in identity; preference controls remain unsaved previews |

Entry routing uses saved availability, pending/local drafts, and saved courses.
The separate onboarding status endpoint derives progress from these database rows.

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
   step remains incomplete until planning is connected and a plan is saved.

These checks save real records in Neon. This checkpoint adds no database reset or
automatic migration. Review editing is available before approval; editing or
deleting saved coursework through the UI is not part of this checkpoint.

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

All 80 frontend tests pass in UTC and America/Los_Angeles. The 10 backend tests
cover availability, daylight-saving recurrence, manual review validation, account
ownership, approval retries, transaction rollback, and compatibility with the
existing extracted-syllabus apply contract. Service tests use controlled responses,
and route tests stub the database; no live Neon writes are performed.
The production build passes. Lint has one pre-existing set-state-in-effect
warning in SyllabusSource.jsx and no new warnings.

The user verified sign-in, refresh persistence, and sign-out in their browser.
Health, registration, /me, and onboarding status also succeeded against their
local backend and Neon. The user also confirmed availability time-zone setup,
editing, deleting, and refreshing. The new syllabus/coursework flow still needs
the laptop checks above. Automated browser interaction was previously blocked by
an automatic approval review usage limit; no visual QA of this checkpoint is claimed.

## Next milestone

Connect study-plan generation and saved study sessions to the existing planner
routes, then finish assignment controls and settings integration.
Visual extraction remains outside the current release scope. Reconcile the
checked-in schema with the working database separately before documenting a
fresh database installation.

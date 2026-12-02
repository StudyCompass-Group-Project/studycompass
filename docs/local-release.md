# Local release integration

Branch: `release/local-v0.1.0`.

This checkpoint combines the team's server and onboarding work. Authentication
and study availability now use the existing backend and Neon database. Sample
syllabus review, its deadlines, course cards, and settings controls remain
previews. This is not yet the complete working release.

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
after pulling this checkpoint: the backend now accepts the Other category.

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

The remaining syllabus preview is still isolated by authenticated user ID in
sessionStorage. It survives refresh in the same tab, but is not database-backed
or guaranteed to survive closing the tab. Source-file bytes remain in memory.
No visual LLM request is made by the preview flow.

## Routes

| Route | Current behavior |
| --- | --- |
| `#/login` | Real registration, login, session restoration, and logout |
| `#/onboarding-study-availability` | Load, add, edit, and remove account-backed blocked time |
| `#/syllabus-upload` | Select a file and prepare labeled sample information |
| `#/syllabus-review` | Edit and approve tab-local sample deadlines |
| `#/calendar-dashboard` | Saved account availability plus locally reviewed sample deadlines |
| `#/courses` | Sample course cards and navigation |
| `#/settings` | Real signed-in identity; preference controls remain unsaved previews |

Entry routing uses saved availability and this tab's syllabus preview. It does
not yet load saved coursework from the backend onboarding status.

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

These actions save real records to the existing Neon database. Sample syllabus
approval still does not mark the server's syllabus step complete.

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

All 67 frontend tests pass in UTC and America/Los_Angeles. The 5 backend tests
cover availability route validation and ownership parameters plus recurring
overnight shifts across daylight-saving changes. Service tests use controlled
responses, and route tests stub the database; no live Neon writes are performed.
The production build passes. Lint has one pre-existing set-state-in-effect
warning in SyllabusSource.jsx and no new warnings.

The user verified sign-in, refresh persistence, and sign-out in their browser.
Health, registration, /me, and onboarding status also succeeded against their
local backend and Neon. Availability's new browser flow still needs the laptop
checks above. Automated browser interaction was previously blocked by an
automatic approval review usage limit; no visual QA of this checkpoint is claimed.

## Next milestone

Persist reviewed syllabus/course/deadline data through the existing authenticated
routes, then load courses and calendar data from the database and connect planning.
Visual extraction remains outside the current release scope. Reconcile the
checked-in schema with the working database separately before documenting a
fresh database installation.

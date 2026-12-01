# Local release integration

Branch: `release/local-v0.1.0`.

This checkpoint combines `server` and `onboarding-syllabus-upload` and connects
the frontend to the existing authentication routes. The local backend uses the
team's existing Neon database. It is not yet a complete working release:
availability, syllabus review, and calendar data still use a labeled local
preview, and saved database coursework is not loaded into those pages yet.

## Run this checkpoint

With a clean working tree, from the repository root:

```sh
git switch release/local-v0.1.0
git pull --ff-only origin release/local-v0.1.0
```

Keep the working `server/.env` on your laptop. Authentication needs
`CONNECTION_STRING` (the existing Neon connection string), `JWT_SECRET`,
`PORT=5000`, `CLIENT_URL=http://localhost:5173`, and `NODE_ENV=development`.
The backend reads `CONNECTION_STRING`, not `DATABASE_URL`; the example file now
matches that existing code. Keep the existing Gemini settings for later work.
Do not replace a working environment file or run `schema.sql` against the
existing database to try this checkpoint. No database migration is included.

Use the working Node 24 installation. In one terminal, from the repository root:

```sh
cd server
npm ci
npm run dev
```

In a second terminal, from the repository root:

```sh
cd client
npm ci
npm run dev
```

Open `http://localhost:5173`. The frontend sends relative `/api` requests;
Vite proxies them to `http://localhost:5000`. The backend must be running.
If port 5173 is occupied, stop the older frontend process and retry. Use
`localhost` consistently instead of switching to `127.0.0.1`.

For a local production-bundle check, `npm run build` then `npm run preview`
from `client` also proxies `/api` to the backend. Keep the backend in its local
development configuration. This proxy setup is not a hosted deployment setup.

## Authentication behavior

- Sign-in uses `POST /api/auth/login` with `{identifier, password}`, then
  `GET /api/auth/me` to confirm the cookie works before opening the workspace.
- Registration uses `POST /api/auth/register`, then logs in separately because
  the existing registration route does not set a cookie. If automatic sign-in
  fails after creation, the form offers Sign In rather than another registration.
- Reload restores the session using `/api/auth/me`. An explicit 401 opens the
  login screen. Network/server failures show a retry screen instead of assuming
  the account is signed out. Protected pages never render during this check.
- Sign out is available on every workspace page and calls `POST /api/auth/logout`.
  A failed logout retains the page and explains that sign-out must be retried.
- The server's HttpOnly cookie lasts up to seven days. There is no separate
  30-day remember-me option. Password reset is still unavailable.
- Credentials and tokens are not written to browser storage. Preview data is
  stored in a separate `sessionStorage` namespace for each authenticated user ID.
  It remains in the same tab after signing out and back in as that user. Another
  account starts with its own empty preview. The earlier anonymous preview is
  neither deleted nor imported into an account. This separation is not encryption
  or a substitute for the backend's existing ownership checks.

## Connected pages

| Route | Current behavior |
| --- | --- |
| `#/login` | Real sign-in and registration; signed-in users return to their preview workspace |
| `#/onboarding-study-availability` | Edit tab-local blocked time shared with the calendar |
| `#/syllabus-upload` | Select a PDF/image and prepare labeled sample information |
| `#/syllabus-review` | Edit a draft and explicitly approve its deadlines |
| `#/calendar-dashboard` | View locally approved deadlines and blocked time |
| `#/courses` | Sample course cards, filtering, and links into syllabus upload/settings |
| `#/settings` | Real signed-in identity; settings controls remain an unsaved preview |

New accounts start at availability. Returning users resume their preview in the
same tab, or the requested workspace URL. This entry routing does not yet use
the backend's onboarding status to load saved coursework.

## Check on the laptop

1. Sign in with an existing test account, or create a new disposable account
   through the UI. This now creates a real database user. A PowerShell
   `-WebSession` does not sign the browser in; enter the same account in the UI.
2. Confirm the displayed username, then reload. You should remain signed in.
3. Add a blocked-time entry, continue with a sample syllabus, edit its details,
   and approve it. Confirm its deadlines appear on the calendar after refresh.
4. Visit Courses and Settings. Confirm your username and Sign out appear on
   those pages and on availability/upload/review, including on a narrow screen.
5. Sign out. Open `#/calendar-dashboard` or use Back: the login screen must
   appear. Try a wrong password; it must show an error without opening a page.
6. Sign in as another test account in the same tab. It must not show the first
   account's draft or blocked time. Sign out and back in as the first account
   to confirm its preview is still there. Closing the tab can clear this data.
7. Stop the backend and reload. Confirm there is a connection error and a Retry
   connection button. Restart the backend and retry.

Source-file bytes remain in memory only: reload requires reselecting the file
for side-by-side review. No visual LLM call is made. Preview actions do not
change `/api/onboarding/status`, because their database save routes are the next
integration step. Its `timezone: "UTC"` is the account's current server default;
the preview still uses the browser's time zone.

## Verification

```sh
cd client
npm test
npm run lint
npm run build
```

All 52 tests pass in UTC and America/Los_Angeles. They cover authentication
request contracts, cookie verification, timeout/401/server-error behavior,
partial registration success, per-account preview storage, validation, calendar
dates, availability conflicts, and syllabus review/storage behavior. Authentication
service tests use controlled responses; they do not access the team's Neon data.
The production build passes. Lint has one existing `set-state-in-effect` warning
in `SyllabusSource.jsx` and no new warnings.

The user confirmed health, registration, login, `/auth/me`, and onboarding status
against the live local backend/Neon database. This checkout has no database
credentials. Full browser interaction and visual checks are still pending:
browser access was blocked by an automatic approval review usage limit.
Use the laptop steps above to verify the integrated UI with the live backend.

## Next milestone

Connect study availability to the existing authenticated save/load routes,
including the account time zone. Then connect reviewed syllabus data, courses,
calendar, and planning to their existing backend routes. Keep visual extraction
outside this release's current scope. Reconcile the checked-in schema with the
working database separately before documenting a fresh database installation.

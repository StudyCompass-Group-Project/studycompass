# StudyCompass

StudyCompass turns reviewed syllabus deadlines and personal availability into a
saved study calendar. This local release candidate uses the team's React/Vite
client, Express routes, existing Neon PostgreSQL database, and Gemini study planner.

Release branch: **`release/local-v0.1.0`**. The official release tag follows the
complete workflow check on the demo laptop.

## Run locally

Use the team's working **Node 24** installation and npm, Git, and an internet
connection for Neon and Gemini. This setup uses the team's existing database;
creating a new empty database is not part of these instructions.

For a new checkout:

```sh
git clone --branch release/local-v0.1.0 https://github.com/StudyCompass-Group-Project/studycompass.git
cd studycompass
```

For an existing checkout, save any local work first, then run from its root:

```sh
git fetch origin
git switch release/local-v0.1.0
git pull --ff-only origin release/local-v0.1.0
```

Keep your working `server/.env`. On a new machine only, create it from
`server/.env.example` and fill in the team's settings:

| Variable | Value |
| --- | --- |
| `CONNECTION_STRING` | Existing Neon PostgreSQL connection string |
| `JWT_SECRET` | Long random signing secret |
| `PORT` | `5000` |
| `CLIENT_URL` | `http://localhost:5173` |
| `NODE_ENV` | `development` for this local setup |
| `GEMINI_API_KEY` | Working Gemini API key |
| `GEMINI_MODEL` | Team's working model name |
| `GEMINI_FALLBACK_MODEL` | Optional working fallback model name |

Keep secrets in the server environment file; never commit it or put keys in the
client. No client environment file is needed for this setup.

Start the backend in one terminal, from the repository root:

```sh
cd server
npm ci
npm run db:migrate
npm run dev
```

The migration adds the availability-buffer columns and is safe to rerun. Stop
the backend before running it. **Do not run `server/db/schema.sql` against the
working database.** The assignment editor itself needs no additional migration.

Start the frontend in another terminal, from the repository root:

```sh
cd client
npm ci
npm run dev
```

Open **http://localhost:5173**. Keep both terminals running. Vite proxies `/api`
to port 5000. Use `localhost` consistently. If port 5173 is occupied, stop the
older frontend process and retry. After pulling updates, restart both processes.
Check http://localhost:5173/api/health for `status: "ok"` and a database timestamp.

If Vite reports that `node:util` has no `styleText` export, check `node -v` in
that same terminal and switch to the team's Node 24 installation.

## Included in this candidate

- Account registration, sign-in, session restoration, and sign-out.
- Saved time zone, blocked hours, and separate before/after transition buffers.
- Manual syllabus review and an explicitly labeled sample workflow; approval
  saves courses and assignments to the account.
- Assignment creation, title/notes/deadline/estimate editing, completion,
  reopening, and confirmed deletion from Courses and the calendar.
- Optional removal of an assignment's upcoming unfinished generated study
  sessions, keeping manual, completed, past, and already-started sessions.
- Study-plan preview, explicit approval, saved sessions, controlled replacement,
  and study-session completion.
- Settings with saved username/email editing, shared account identity, the saved
  time zone, an availability shortcut, and a short workflow guide.

Automatic visual syllabus extraction, external calendar sync, and advanced
dependency scheduling are deferred. Settings marks theme switching, notifications,
calendar integrations, and additional account controls as coming soon. These
previews do not save preferences, send reminders, or claim a connected calendar.
Password changes/reset, course editing/deletion, and free-form study
session editing are not wired into this release UI. Change the saved account time
zone from Study Availability. Original syllabus files are not uploaded by the
manual-review workflow; reselect a local file if its preview needs restoring.

## Verify and rehearse

From `client`, run `npm test`, `npm run lint`, and `npm run build`. From `server`,
run `npm test`. Tests use controlled database/provider responses; the demo laptop
must still verify the live workflow with Neon and Gemini.

Use the [local release checklist](docs/local-release.md#laptop-check-assignment-controls)
to test assignment editing and persistence, followed by the
[complete workflow and recording checklist](docs/local-release.md#complete-workflow-and-demo-recording).
The same document describes planner checks, account isolation, and known
limitations, plus the [Settings check](docs/local-release.md#laptop-check-settings).
Record the demo after these checks pass, then tag the tested commit
and publish the official release notes.

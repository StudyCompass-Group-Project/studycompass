# Local release integration

Branch: `release/local-v0.1.0`.

This checkpoint combines `server` and `onboarding-syllabus-upload`. The frontend
pages are connected; database setup and authenticated API wiring are the next
release milestones. It is not yet a complete working release.

## Run this checkpoint

With a clean working tree, from the repository root:

```sh
git switch release/local-v0.1.0
git pull --ff-only origin release/local-v0.1.0
cd client
npm ci
npm run dev
```

Use the working Node 24 installation. Open the URL printed by Vite. No database
or Gemini key is needed for the current frontend preview.

## Connected pages

| Route | Current behavior |
| --- | --- |
| `#/login` | Sign-in and create-account forms; account creation advances the preview only |
| `#/onboarding-study-availability` | Edit blocked time shared with the calendar |
| `#/syllabus-upload` | Select a PDF/image and prepare labeled sample information |
| `#/syllabus-review` | Edit a draft and explicitly approve its deadlines |
| `#/calendar-dashboard` | View approved syllabus details, deadlines, and blocked time |
| `#/courses` | Sample course cards, filtering, and links into syllabus upload/settings |
| `#/settings` | Settings design preview; changes are not saved |

Calendar, Courses, and Settings link to each other and to availability. Courses
and Settings have navigation on small screens. Their upload links use the same
upload/review flow as the calendar. New users complete availability first.

## Try the flow

1. Select **Create Account**, enter dummy values, grant syllabus permission,
   and select **Continue to availability preview**. No real account is created.
2. Add a commitment or continue with an empty schedule.
3. Select a PDF, PNG, or JPG up to 10 MiB, then continue with sample extraction.
4. Edit course details and deadlines. Visit the calendar before approval to
   confirm that draft deadlines have not appeared.
5. Return through Upload Syllabus and Resume review, check the confirmation
   box, then confirm and open the calendar.
6. Navigate to Courses, Settings, and availability; return to the calendar and
   refresh. Approved records and availability should remain in the same tab.

Draft text, approved records, and availability use `sessionStorage`. Source
file bytes are not stored: refresh requires reselecting the file for its preview.
Starting a new account preview clears the prior preview data. Courses still
show independent sample cards; the calendar shows the actual reviewed records.
Settings, external calendar sync, and real authentication are not connected.
No visual LLM call is made by this frontend flow.

## Verification

```sh
cd client
TZ=UTC npm test
TZ=America/Los_Angeles npm test
npm run lint
npm run build
```

The existing 39 tests cover authentication-form validation, calendar dates,
availability recurrence/conflicts, and syllabus draft/approval/storage behavior.
Lint currently reports an existing `set-state-in-effect` warning in
`SyllabusSource.jsx`, which manages file-preview object URLs.

At this checkpoint, all 39 tests passed in both time zones and the production
build passed. Visual and browser interaction checks of the combined pages are
still pending: browser access was blocked by an automatic approval review usage
limit. The earlier browser results in the individual page documents describe
their source branches, not this combined release checkpoint. Use the flow above
on your laptop to check navigation, refresh, upload, review, and approval, plus
the Courses/Settings layouts at desktop, tablet, and phone widths.

## Next milestone

Make the backend reproducible against a local PostgreSQL database: reconcile
the database environment variable/SSL settings and the missing syllabus owner
column, then verify health, registration, and login. After that, connect the
frontend to authenticated backend requests and database persistence.

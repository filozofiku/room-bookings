# Afati Janar 2027

The exam session covers **15 January–15 February 2027**, inclusive. The public
sidebar opens `#afati-janar-2027`. Its separate schedule lists only confirmed
`Provim` reservations in this date range, with search, cohort and delivery-mode
filters. It uses the existing university account gate. The session feed opens
only while this tab is active and stops on navigation or sign-out.

In **Rezervimi i sallave**, choose **Provim**. Select at least one of the 36
exam cohorts defined in `public-schedule/exams.js`, and choose:

- **Fizikisht**: exactly one existing room is required.
- **Online**: no room; the online link is optional.
- **Dorëzim i detyrës**: no room or online link.

Exam cohorts combine the teaching timetable's numbered groups and elective
subgroups. Their stable IDs are `eg_01` through `eg_36`. Do not reorder this
catalog after reservations exist. Ordinary activities retain their existing
teaching subgroup choices. Exam names, delivery modes and public tab labels have
English translations.

Existing staff permissions and approval requirements apply, including rooms 102
and 127. Exams are excluded from the weekly public-event email, like other
teaching assessments. Other notification and reservation management flows are
preserved.

## Daily conflict rule

Every confirmed exam writes both ordinary period occupancy and
`<exam-group-id>__exam_day` entries in the shared `eventDays/<date>` document.
Firestore rules require the exact lock changes atomically with the reservation
and its matching public record. Concurrent transactions retry against that same
day document; overwriting another reservation's daily lock is forbidden.

The daily lock applies to all delivery modes, all rooms, all times and every
selected exam cohort. Editing releases old locks and claims the new ones;
cancellation releases them. Pending requests do not occupy resources. Approval
rechecks availability, and a late conflict leaves the proposal pending.

Exam schema validation runs on the required matching public document; private
student recipients remain validated on the reservation. This leaves expression
budget for two-date edits, approvals and notification records. Ordinary event
validation is preserved.

## Activation

Publish the tested Firestore rules before either updated client. Prepare the
additional calendar days with the existing service account:

```sh
node scripts/configure-exam-session.mjs
node scripts/configure-exam-session.mjs --apply
```

The command previews changes by default. Apply creates only missing dates in a
transaction, saves a local backup in `/tmp`, and verifies the result. Existing
calendar policy is preserved; an already closed date requires review. The
semester boundaries and regular teaching schedule are not extended.

Deploy the booking build and the public timetable files, including `exams.js`,
`exam-schedule.js` and `exam-schedule.css`. The public deployment's existing
static-file copy includes them. No email worker deployment is required.

Initial activation was blocked by `RESOURCE_EXHAUSTED: Quota exceeded.` The
quota block cleared before publication; all 32 exam calendar dates were then
created and verified without changing semester dates or regular teaching.

## Verification

- `node tests/exams.test.mjs` checks the exact cohorts, boundaries, modes, daily
  conflicts, own-edit exclusion and exam-only public filtering.
- `tests/exams.rules.mjs` exercises real security rules for ordinary and elevated
  staff, invalid and forged writes, concurrent bookings, edits, cancellation,
  pending and late approvals, and maximum-size multi-group exams.
- `tests/exams.browser.mjs` exercises booking and the separate session tab,
  exact visible groups, dates, modes, conflicts, filters, English and mobile.

The browser suite uses the repository's existing Playwright fixture convention;
the rule suite uses the local Firestore emulator on port 8080.

Final validation passed: production build, 37 unit test files, 21 emulator
security checks, the exam browser suite, and the existing booking browser
regression suite.

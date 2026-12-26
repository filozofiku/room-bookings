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

## Shared rooms for one user's exams

Physical exams created by the **same booking owner** may overlap in the **same
room** for different student cohorts. The room and selected teachers are held by
all of that owner's overlapping exam records. Different owners cannot overlap in
that room; non-overlapping exams by different owners remain allowed. A teacher
cannot be assigned simultaneously to different rooms. Online exams and regular activities retain teacher-time conflict checks.
Assignment submissions keep their listed teachers without reserving their time;
the one-exam-per-cohort-per-day rule still applies to every mode. Approval uses the original request owner's identity, including when an
administrator approves or edits another person's exam.

Exam `eventDays` use `examRoomStorage: 'sessions-v2'`. The previous `sessions-v1`
format remains readable until migrated. Version 2 omits teacher period locks for
assignment submissions; existing assignment records keep their teacher lists. `bookings` retains exclusive
student-group period locks and daily cohort locks. `examRooms` holds separate
claims grouped by room and booking owner; `examBusy` is the distinct union of
room/teacher periods for each group of claims. All fields change in the same
transaction as the booking, publication, notifications and schedule revision.
Removing or moving one exam releases only its own claim and preserves every
remaining claim. Metadata-only edits do not rewrite occupancy.

Security rules validate exact claim keys and indexes, preserve other claims, and
reject owner forgery, index tampering, removal of another reservation's locks,
and downgrades to the old day format. Date-document writes require a companion
reservation creation, revision increment, or deletion; that required reservation
write enforces staff authorization. Large exams use exact key-count and pattern
checks to stay within Firestore's expression budget. Existing day formats remain
supported outside the migration.

After deploying the tested rules and both clients, run the preview and then the
atomic upgrade:

```sh
node scripts/configure-exam-room-sharing.mjs
node scripts/configure-exam-room-sharing.mjs --apply
```

The upgrade is limited to the 32 exam dates. It verifies occupancy against the
confirmed reservations before writing, saves a private backup in `/tmp`, and
advances the public schedule revision. It does not change exam records or pause
booking. Re-running it is safe. Already-open older booking pages should reload
following the upgrade. Timetable import and resource-migration tools preserve
the new format.

The exam tab now has responsive inner padding, a grouped filter area, a compact
refresh toolbar, and consistent card spacing. Desktop and mobile browser checks
assert that controls and cards remain inset from the white container.

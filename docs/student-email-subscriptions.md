# Student schedule email subscriptions

In **Orari im → Njoftime me email**, sign in with Google using a verified
`@student.uni-pr.edu` account, select one or more saved schedules or activities,
and save the subscription. Students can follow groups, teachers, rooms, individual
weekly classes, or particular reservations. Saved email subscriptions remain
available in this panel across devices even if local calendar selections are
removed. Uncheck selections and save to remove particular subscriptions, or use
**Ndaloni të gjitha njoftimet** to stop everything, including queued mail.

Firestore enforces verified email ownership; the Google domain hint alone grants
no access. Students can read/write only `scheduleSubscriptions/{their UID}`.
Recipient addresses, subscriptions, change events and delivery receipts are never
public. Student access does not grant staff booking permissions.

Each subscription preserves its original start time per selection. Adding another
selection does not discard pending changes for existing selections. Individual
classes resolve to the stable IDs in `calendar-classes.json`, so later time/room
edits, moves and cancellations continue to match the original class. Publish that
catalog together with the corresponding official HTML exports and CSV import.

The app writes `scheduleChangeEvents` atomically with confirmed reservation
creation, edits, cancellation, regular class cancellation and restoration. Moves
are represented by the replacement reservation and its original class reference;
pending/rejected requests do not send student schedule emails. The CSV importer
also journals regular timetable changes and adjusted reservations in its atomic
import transaction. Updating HTML exports alone does not change the authoritative
Firestore schedule; use the CSV importer for official timetable updates.

Both the Apps Script worker and `mailer/run.mjs send` process these events. Matching
uses both the old and new schedules, so students subscribed to either affected
room/group/teacher receive the change. Multiple matching selections produce one
email per student per event, sent individually. Per-recipient leases and receipts
prevent concurrent/repeated workers from resending completed deliveries. Failed
deliveries remain queued for retry; the worker checks subscription state again
immediately before sending. Existing delivery windows, quotas and worker budgets
still apply. A crash after SMTP acceptance and before saving the receipt can still
cause a retry, as with the existing mail queues.

Deploy the booking build, public schedule files (including the new
`student-subscriptions.js`, `student-subscription-model.js`, styles and translations),
Firestore rules and the active email worker together. Rebuild Apps Script with
`node scripts/build-apps-script.mjs` and update its deployed source if it is the
active worker. Google sign-in must be enabled and the public timetable's domain
must be present in Firebase Auth's authorized domains. No new SMTP credentials,
student mailing list, or student staff profiles are required. Reload staff tabs
after rollout so mutations use the new journal-writing code.

Validation: `tests/schedule-subscriptions.test.mjs`,
`tests/schedule-subscriptions.rules.mjs`,
`tests/schedule-subscriptions.browser.mjs`, `tests/apps-script.test.mjs`,
and the existing class move/edit/cancellation and personal-calendar suites.
Rules/browser tests use the same `TEST_MODULES_DIR` setup as the existing suites.

## Exam cohorts

In **Orari im → Provimet**, search the list of 36 whole-year exam cohorts, such as **Psikologji-1BA**,
and use the same **Shtoni në orarin tim** checkmark as the other cards. Exam
groups appear in **Përzgjedhjet tuaja**, the combined personal week, and the
existing email subscription choices. Select them in **Njoftime me email** and
save to enable notifications. Local selections and email opt-in stay separate,
as for teaching groups, teachers, rooms and individual reservations. Removing the final
choice and saving stops the subscription; the stop-all button remains available.

Exam choices use `{kind:'exams',name,groupId}` with stable `EXAM_GROUPS` IDs.
These same objects are valid saved personal selections. Calendar subscriptions
encode them as the additional `exam` selection type; existing URL types retain
their original byte values. Only confirmed exams for those cohort IDs match.
Calendar booking reads include the exam-session end date without extending
regular teaching or adding polling. The
worker matches confirmed exam creations, edits and cancellations against both
old and new cohort IDs, including multi-cohort exams and all delivery modes.
Normal classes and other exam cohorts do not match. Start timestamps, private
receipts, opt-out checks and delivery deduplication use the existing pipeline.
Emails show the exam cohort names and delivery mode. New subscriptions receive
future changes, without replaying earlier events. No extra polling or collection
queries are introduced. Publish both copies of the subscription model and the
rebuilt Apps Script worker before enabling the public card.

# Request references, history, approval inbox and class moves

## References and activity history

Requests have a stable `K-<Firestore ID>` reference. Confirmed reservations use
`R-<Firestore ID>`. An approved initial request retains the same ID; an edit
proposal has its own request ID and keeps the existing reservation reference.
Rejected initial requests do not display a reservation reference in their emails.

References appear in receipts, management cards, review dialogs and notification
emails. Request emails open the approval inbox filtered to the exact request.
The management search accepts references as well as titles, dates and names.

History combines immutable activity events with existing submission, decision,
modification and cancellation snapshots. New activity records include the actor
name and the validated booking snapshot. Edits display recorded before/after
values; missing historical details remain explicitly unknown. Records cannot be
rewritten by staff. Owners can read their own records; elevated users can read
all records. Private student email lists remain restricted to these users.

Opening a history panel performs one bounded query (at most 100 activity records),
reused until refresh or account change. Selecting **Të anuluara (historiku)** loads
up to 100 cancellation records on demand. This includes self-cancellations even
when no notification was needed. These are recorded history limits, rather than
an assertion that every old action has a complete snapshot. There are no new live
listeners or background polling for history.

## Approval inbox

Elevated users have a dedicated **Kërkesat për miratim** screen. It shows each
request's reference, requested date/time/room, requester, submission timestamp and
waiting time. Users can search, sort by activity date or longest wait and refresh
explicitly. Activity dates within the next two calendar days or already past are
highlighted.

Requests are related only through explicit `requestLinks` documents. Matching
titles never combine requests automatically. Only the owner or an elevated user
can link requests, and both requests must have the same owner. Links are
immutable; removing a link deletes the relationship only. Approving, rejecting
or withdrawing one request never decides the others. Related completed requests
remain visible while another linked request is pending.

## Guided regular-class moves

**Zhvendosni mësimin** is available on a scheduled class in **Anulimi i mësimit**.
The flow starts from its trusted class ID and dated occurrence. It preserves the
course, teacher IDs, group IDs and duration. The user selects a new room, date or
start time and supplies a public reason of up to 500 characters. A confirmation
shows the original and proposed schedules.

The source occurrence stays scheduled while the user fills the form and while
any required approval is pending. Confirmation or approval rechecks source
state, role permissions and destination availability in a transaction. It writes
the replacement reservation, public booking, destination locks, original dated
cancellation and one movement notification atomically. Conflicts, rejection and
concurrent moves cannot leave the original cancelled without its replacement.

Existing special-room and account approval restrictions apply. Ordinary teachers
cannot book make-up teaching in rooms 102/127. Moving out of a special room also
requires approval for an ordinary teacher.

The original public timetable entry is labelled **Zhvendosur**, retaining its
reason. The replacement shows the original date and room. If both are in the
loaded week, the source's details link directly to the replacement. On another
week, the replacement appears on its new date. Calendar subscribers receive the
existing dated cancellation behavior; the replacement retains the existing
separate booking calendar action.

The teacher movement email contains the mover, original schedule, replacement
schedule, reason and reservation reference. The existing recipient resolver
excludes the mover's own teacher identities and retains per-recipient delivery
receipts and retries. No historical jobs are requeued. Optional student notices
use the same relocation summary. An active replacement must be cancelled before
the original class can be restored; restoration still checks availability.

## Deployment order

These changes require coordinated Firestore rules, booking client, public
timetable and email-worker updates. Publish the rules, then the rebuilt email
worker, then both websites. Movement notices require `deliveryVersion: 3` when
claimed; the rules prevent an older worker from claiming them with its older
cancellation template. Existing worker settings, triggers, sender, budgets and
receipt history must be preserved.

The working tree includes other earlier work. Publish only this task's changes.
In particular, the local worker also contains unrelated quiet-hours changes;
rebuild the release worker from the published worker source plus the shared
mailer changes in this task. Do not copy the entire working tree or the local
worker bundle into production.

## Validation

The production build and targeted model, email-template and Apps Script tests
pass. Browser checks cover explicit related requests, independent approvals,
references, lazy cached history, cancelled history, English/mobile rendering,
direct and pending class moves, public moved-class details, and notification
status regressions. Emulator tests cover ownership, immutable history snapshots,
request-link privacy, direct and approved moves, late conflicts, concurrent
moves, 16-period duration limits, restoration and the worker-version guard.

# Firestore read reductions (December 2026)

## Calendar sources

`publicSchedule/current.updatedAt` is a public timestamp, committed atomically with
booking creation, changes, cancellations and dated class changes. Rules can require
it using `settings/control.scheduleRevisionRequired`. Imports, migrations and the
public-booking backfill also advance it. Any future trusted writer that changes
public calendar data must advance this document in the same atomic operation.

Background personal-calendar checks read this small record and reuse the saved
public catalog and semester snapshot if it is unchanged. CacheService is backed
by chunked Script Properties so cache eviction does not trigger a semester scan.
The two durable slots are size-limited; exceptionally large sources fall back to
fresh reads. Shared storage contains only public source data, never a person's
calendar ID, selections, credentials or Google events. Snapshot reads check the
revision again before saving. Missing versions or failed source reads throw and
preserve existing Google events. Explicit manual checks bypass saved sources.
Individual-event feeds use public document caches keyed by the revision.

Deploy rules with enforcement disabled, initialize the timestamp, publish all
writers, update both existing Apps Script deployments, then enable enforcement.
Older open booking pages must reload when enforcement is enabled.

## Administrative views

Email history loads 20 recent records per queue with stable Firestore cursors.
The older-notifications button appends the next page. Up to 50 actionable records
per queue are included on refresh so older failures remain visible; additional
history remains accessible through pagination. Public digest receipts are queried
by the selected `weekStart`; changing weeks reloads that week's receipts. Owner
filters remain in place for regular staff. Deployed composite indexes are recorded
in `monitoring/history-indexes.json`.

Reports use server-side timestamp/date filters and read matching results in pages
of 250, without truncating totals. Local date bounds use Europe/Tirane, including
23/25-hour days. Older requests and their decisions are retained through the end
of the requested period to compute the historical pending count. Older student
notification batches that complete later or remain active/failed are also queried
so per-recipient timestamps and partial sends are included. The explicit
"since records began" option requests all recorded dates.

The make-up course catalog is loaded once per signed-in account when a make-up
form or edit needs it. Exam entry and management initialization skip its 90 rows.

## Alerts

Two enabled Cloud Monitoring policies notify `jon.konjufca@uni-pr.edu` at 35,000
and 45,000 quota read operations. They query the existing quota metric; alerts
make no Firestore reads. The source is `monitoring/firestore-daily-reads.mql`;
`scripts/configure-quota-alerts.mjs --apply` idempotently configures the email
channel and policies using an authorized Monitoring credential.

The query groups samples by Pacific calendar date and excludes previous dates.
Monitoring ingestion and email delivery introduce delay. Native MQL alerts have a
24-hour lookback maximum: in the last hour of the 25-hour autumn DST day, the
first hour is excluded and the total can be understated. This limitation is also
included in both alert descriptions. A separate persisted counter would remove
that limit, but the required API operations rejected this project's disabled
billing state. Billing was not changed, and the unused trial service account,
key, IAM grants and GitHub secret were removed.

Policies: `5911402372216018742` (35,000), `3588799691422788943` (45,000).
Notification channel: `7966814944938608567`.

## Verification

Unit checks cover saved-source reuse after eviction, revision invalidation,
source failure preservation, timezone date bounds and existing calendar behavior.
Browser checks cover exam and management lazy loading, multi-page history,
selected-week receipts, reports, approvals, and the booking workflow. Emulator
security checks cover version permissions and exam writes with enforcement on.
Monitor actual daily usage after deployment; alerts do not cap reads and the
50,000-read Spark availability limit still applies.

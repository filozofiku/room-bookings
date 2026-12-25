# Firestore quota audit — 25 December 2026

The recent outage was the project's **daily document-read allowance**, not its
write allowance. Cloud Monitoring identifies the exceeded limit as
`ReadOperationsPerProjectPerDay` for
`firestore.googleapis.com/read_operations_per_project`. Billing is disabled and
no Cloud Monitoring alert policies are configured.

## Observed usage

These are Cloud Monitoring estimates, not exact billable totals. Quota days run
from midnight Pacific: in December, 08:00 UTC / 09:00 Europe/Tirane. The report
uses one `firestore_instance` representation of the document metrics and one
`datastore_request` representation of API metrics, avoiding duplicate resource
representations. Hourly buckets were aligned to whole UTC hours.

| Pacific quota day | Estimated document reads | Estimated writes, including no-op updates |
| --- | ---: | ---: |
| 20 December | 47,994 | 79 |
| 21 December | 52,039 | 150 |
| 22 December | 48,467 | 97 |
| 23 December | 55,998 | 154 |
| 24 December, through 23:00 UTC only | 30,840 | 52 |

The 23 December quota day includes 42,472 query reads, 13,509 lookups and 17
not-found reads. API metrics record HTTP 429 / `RESOURCE_EXHAUSTED` failures
through the early hours of 24 December until the Pacific daily reset. The outage
predates publication of the January exam feature at approximately 23:09 UTC on
24 December, so that release did not cause this incident.

Cloudflare recorded 43 visits and 144 page views on 23 December; that day's
analytics are sampled. This is supporting context, not a complete inventory of
Firestore callers or long-lived browser tabs.

## Identified contributors

### Continuous calendar reads

Even quiet overnight hours recorded approximately 1,600–2,100 document reads per
hour. A representative quiet hour recorded 775 lookups, 837 query reads, seven
BatchGetDocuments calls, 229 GetDocument calls and 97 RunQuery calls.

The deployed **Faculty Google Calendar Sync** project has an active five-minute
`syncFacultyCalendar` trigger using **Version 7**. Its published version was
inspected in Project History, rather than relying only on local source. The
published source includes the whole-schedule reader in
`calendar-service/personal.js` and the individual-activity reader in
`calendar-service/worker.js`. Aggregate reporting confirms one active calendar
connection, including non-student identities.

A whole-schedule dynamic refresh reads all reservations within the semester and
all teaching-date control documents, even when the subscriber selected only one
part of the timetable. At the time of the audit there were **115 matching
reservations and 78 teaching dates**: **193 document reads per cache miss**.
At twelve misses per hour, this path alone would use **55,584 reads per day**,
before reference data, email, staff screens or other readers. This is an upper
scenario, not a measured attribution: the five-minute shared cache reduces actual
misses, but it is best-effort and separate in the feed and sync projects.

The individual-activity reader also checks dated semester occurrences and uses a
60-second shared document cache. Manual refreshes deliberately bypass the cache.
The public calendar feed's recent executions were comparatively infrequent, so
its workload should not be conflated with the continuously running sync trigger.

These paths fit the steady background read pattern. Aggregate metrics do not
provide an exact split between the calendar services and every other caller.

### Large administrative history downloads

The current email-status loader fetches all seven notification collections and
all public-email delivery receipts. Current collection counts imply **at least
1,344 documents per elevated status refresh**, before public-event documents,
settings and the booking page's other reads. The 860 stored public-email delivery
receipts are downloaded again even when most are historical.

The reporting dashboard fetches twelve complete collections before applying its
date filter in memory: **1,281 documents per refresh**, plus control/profile
records. The booking/management loader also reads **90 weekly-room course
records**, including on exam and management routes that may not use them.

The 23:00–00:00 UTC interval leading into 24 December recorded **10,712 query
reads**, 45 ListDocuments calls and 125 RunQuery calls. Full-history administrative
loads are a plausible contributor to this burst; existing telemetry cannot assign
that hour to a particular page, person or verification tool.

### Email worker safeguards are already deployed

The existing Apps Script email worker has the persistent **6,000 accounted
reads/day** and **1,500 writes/day** budgets, five-minute queue scans, a completed
weekly-digest marker and a quota-exhaustion guard. Its latest inspected execution
reported **1,656 accounted reads and 14 writes** for the current Pacific quota day,
with zero pending jobs, zero emails sent and no errors in that execution.

The legacy GitHub email workflow is manually disabled, so it is not a second
scheduled sender. Reporting workflows are active, but observed executions occur
only a few times per day; current subscription collections contain zero email
subscriptions and one calendar reporting record. These do not explain the steady
thousands of document reads per hour.

## Recommended improvements

1. **Make calendar refreshes conditional on a shared schedule revision.** Keep a
   small public revision record that changes atomically whenever a booking,
   cancellation, restoration or official timetable changes. A calendar check can
   read that record and reuse a validated snapshot while its revision is unchanged.
   Retain explicit manual refresh and preserve existing calendar events on source
   failures. Budget and measure reads in both calendar projects, including cache
   misses and failures. This addresses the largest continuous consumer while
   retaining immediate booking updates on the website.
2. **Bound administrative reads.** Load current/pending notices first, select a
   digest week before loading its receipts, and paginate older history. Apply
   report date ranges on the server or use validated daily aggregates; disclose
   coverage when historical records lack timestamps. Fetch the weekly-room course
   catalog only when a make-up class flow needs it. Retain explicit access to older
   history rather than silently truncating it.
3. **Add usage alerts before the hard cutoff.** Use Cloud Monitoring, with initial
   review thresholds such as 35,000 and 45,000 daily reads and abnormal sustained
   read rates. Confirm an institutional notification recipient before enabling
   notifications. Alerts should not themselves poll Firestore or disable bookings.
4. **Consider Blaze for availability.** Billing would remove this free-tier daily
   cutoff while retaining free allowances. It requires explicit billing approval;
   an alerts-only budget is not a spending cap. Query optimizations remain useful
   on either plan. Free-tier availability cannot be guaranteed under arbitrary
   traffic solely by optimizing normal workloads.

## Scope and limitations

This investigation was read-only in production: no billing, triggers, delivery
state, calendar connections, booking availability or security rules were changed.
It did not run a sender, refresh calendar contents, delete historical records or
requeue deliveries. Small configuration reads and inexpensive aggregation counts
were used instead of downloading user records for the audit.

Project-level IAM has no Firestore Data Access audit configuration. A Cloud
Logging query also hit the shared API client's logging-read quota, so historical
per-caller attribution could not be established from Data Access logs. Do not
interpret the source-based calculations above as a measured per-service invoice.
The metrics, active trigger, published source, worker execution log and collection
counts support the priorities above without that attribution.

## References

- [Firestore quotas and daily reset](https://firebase.google.com/docs/firestore/quotas)
- [Monitoring estimates and billing differences](https://firebase.google.com/docs/firestore/monitor-usage)
- [Read and listener pricing](https://firebase.google.com/docs/firestore/pricing)
- [Project metrics](https://console.cloud.google.com/monitoring/metrics-explorer?project=filozofiku)

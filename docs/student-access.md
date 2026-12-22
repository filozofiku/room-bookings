# University website access

The timetable and guide require sign-in with a verified `@uni-pr.edu` or
`@student.uni-pr.edu` account. Approved active teachers and administrators also
retain access. University accounts without a `users` profile get the same reading,
personal-schedule and opt-in subscription access as students; this creates no
staff profile and grants no booking, cancellation, approval or reporting rights.
Firestore remains authoritative for staff actions and private subscription data.

The shared Firebase adapter restores the account before loading the timetable and
live booking feed. Signing out locks the content immediately, closes activity
modals and stops the booking listeners. Account switching rechecks eligibility.
The guide uses the same entrance. Failed authentication and blocked popups show a
retry action. Google’s account chooser accepts both university domains.

The only application navigation is a vertical sidebar, including on phones. Its
first destination is Udhëzuesi. It collapses on mobile and after a mobile tab is
selected. Staff links continue to depend on the approved profile.

A visit to the root preserves the bare URL through sign-in, restored sessions,
initial rendering and background updates. Selecting a destination, schedule or
week then updates the URL. Explicit shared links retain their date and selection.
Regular teaching is bounded by 15 September–31 December 2026, excluding holidays,
even when live calendar metadata is missing or incorrectly says `fetActive:true`.
Dated reservations remain independent.

Saved choices stay on the device. Email notifications still require explicit
selection and saving; sign-in alone never subscribes anyone. Subscription rules
bind each record to its account’s email and UID. The email worker accepts the
same subscriptions, including faculty accounts. Rebuild its generated Code.gs and
save it in the existing Apps Script project without changing properties or triggers.

The user chose application sign-in on GitHub Pages. Raw static exports and calendar
feeds remain public, as do the sanitized reference/feed Firestore reads needed by
existing calendar services. This is not private file hosting.

Validation: university-access.test.mjs, student-access.browser.mjs,
user-guide.browser.mjs, personal-calendar.browser.mjs and the subscription and
reporting Firestore emulator suites cover access, preserved staff permissions,
URLs, navigation, semester boundaries, subscriptions, sign-out and mobile layout.

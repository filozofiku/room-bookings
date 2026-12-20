# Public, student and staff navigation

The timetable, guide and booking portal use the same sidebar order:

- **PËR PUBLIKUN**: Kalendari akademik, Sot, Sallat e lira, Udhëzuesi.
- **PËR STUDENTËT**: Orari im.
- **PËR STAFIN AKADEMIK**: existing staff tools and sign-in.

The public landing page opens the academic calendar. Public pages and the guide
remain available without signing in. Direct `#orari/im` links, including the
installed app's start URL, display the student entrance until Firebase restores
or establishes a verified `@student.uni-pr.edu` account. A domain hint in Google's
account chooser is supplemented with an actual verified-domain check. Staff,
other domains, unverified student accounts, failed connections and blocked popups
receive a visible status or error. Authentication problems do not block public
navigation.

`student-account.js` creates one shared Firebase connection for the student
entrance and email subscription controls. Signing in under Orari im does not
create an email subscription. Opening **Njoftime me email** uses the signed-in
student and loads that student's subscription without another popup; selecting
schedules and clicking **Ruani abonimin** is still required. Existing server rules
continue to protect private subscription records and verified student-only writes.
Signing out from either student control locks Orari im immediately and closes any
personal activity dialog. Firebase's authentication watcher also handles sign-out
or account changes from another tab. Staff accounts retain their existing staff
permissions, but cannot enter the student workspace with a staff address.

Saved schedule choices remain local to the browser/device, as before. The entrance
controls access to the personal workspace; the underlying faculty timetable
continues to be public. Calendar-service authorization remains a separate Google
Calendar consent step.

Publish the new modules, updated timetable HTML/translations/styles and guide to
the public site, and the corresponding sidebar and styles to the booking site.
No Firebase rule, account-permission, email-worker or calendar-service deployment
is needed. The service worker still caches only its offline page and icons.

Validation: `student-access.browser.mjs` checks navigation, public routes, invalid
and unverified accounts, shared email sign-in, subscription confirmation, restored
sessions, logout, popup errors, English and mobile layout. Existing personal
schedule/calendar regression suites use an explicit authenticated student fixture;
the email-control suite continues to test account switching and subscription
errors separately.

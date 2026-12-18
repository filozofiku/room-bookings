# Installed app and whole-schedule calendars

Students can install the public timetable as **Orari im**, then connect their
saved groups, teachers, rooms and individual activities to a separate calendar.
The home-screen widget is supplied by Google Calendar or the phone's calendar app.

## Install the app

- Android/desktop: open **Instaloni aplikacionin** and use the installation button
  when the browser offers it. Otherwise use the browser menu's **Install app** or
  **Add to Home screen** option.
- iPhone/iPad: open the site in Safari, choose **Share → Add to Home Screen → Add**.
- Launching the installed icon opens **Orari im** in its own window. Schedule
  choices stay in that browser/app's local storage. If a device uses separate
  storage for the installed app, select schedules inside that app as well.

The manifest uses a stable root ID, a personal-calendar start URL, standalone
display and university-seal icons. The service worker caches the offline page and
icons only. It does not cache Firestore, authentication, calendar feeds, booking
pages, or timetable snapshots. An offline launch explains that the current
schedule cannot be verified and keeps the existing locally saved choices.

## Connect My schedule and add a widget

1. Choose schedules/activities in **Orari im**.
2. Open **Kalendar dhe widget → Përgatitni kalendarin tim**.
3. Open **Lidhni / përditësoni në Google Calendar**, select your Google account and
   authorize the existing calendar connection service if requested.
4. On Google's connection page, review the selections and explicitly choose
   **Lidhni / përditësoni Orarin tim**. Preparing/opening a link does not create a
   calendar connection.
5. Enable **Fakulteti Filozofik · Orari im** in the Google Calendar mobile app.
   Add Google Calendar's home-screen widget on Android or iPhone. The Google
   calendar can also be enabled in Apple Calendar through the user's Google account.

Whole group/teacher/room selections automatically include new matching classes
and reservations. Individual selections follow their stable activity IDs.
Overlapping selections produce one event per activity. Dated class cancellations
become recurrence exceptions; moves include their replacement reservations.
Edits patch existing managed events, while removals/cancellations remove them.

When local selections change, prepare a new link and confirm it again on the
Google connection page. This updates the same personal calendar and replaces its
previous selections. Preparing an empty selection provides an explicit,
confirmation-protected way to clear the app-managed events. **Stop automatic
updates** stops following the selection and leaves the current calendar copy;
the confirmation explains that those events will no longer update.

The separate Google service checks approximately every five minutes. Shared
public-source snapshots may be up to five minutes old. Google triggers, provider
quotas and device/widget refresh policies can delay visible updates. Manual checks
bypass the shared source cache. Large changes are applied in bounded batches and
the connection screen indicates unfinished work. Existing email notifications
continue independently, with their verified student-email restriction unchanged.
Calendar connections use the user's own Google authorization.

## Apple Calendar and URL subscriptions

The same panel offers an anonymous combined `webcal:`/HTTPS subscription for
Apple Calendar and other calendar applications. It produces a single calendar
with stable per-activity UIDs, weekly teaching and dated reservations. The token
contains only public resource/activity IDs, not emails or OAuth credentials.
Anyone with the link can reconstruct the public selection; treat it as a shareable
calendar link. Calendar applications decide when to refresh it.

A URL records the chosen resources, so new matching activities appear without
changing it. Changing the selection itself requires replacing the old subscription
URL. Previously downloaded/imported `.ics` files and older individual subscriptions
remain separate copies; remove those if they duplicate the whole-schedule calendar.

## Public sources and deployment

`build-calendar-classes.mjs` now records canonical teacher, room and subgroup
memberships from the official exports, including shared whole-year classes.
Publish the rebuilt `calendar-classes.json` and builder together with the app.
The public site workflow includes `.webmanifest` files in its Pages artifact.

The public feed and user-owned Google sync remain separate Apps Script projects.
Rebuild with `scripts/build-calendar-service.mjs` and
`scripts/build-calendar-sync.mjs`, save the matching bundles, then update the
existing deployment versions without changing URLs, scopes or execution identity.
The feed remains **Anyone / User deploying**; Google sync remains **User accessing**.
No email-worker, Firebase-rule or booking-write changes are needed.

The whole-calendar reader fetches only public sources. It queries public bookings
and fetches named teaching dates at the same Firestore read time, without listing
the restricted calendar-date collection. Public reference data and complete
snapshots are cached across users; user selections and calendar IDs stay solely
in User Properties. Source failures never produce an empty calendar or trigger
removal of existing Google events. Calendar writes send no invitations and touch
only the separate app-created calendar's marked events.

Validation includes `personal-calendar-sync.test.mjs`,
`personal-calendar-worker.test.mjs`, `pwa-personal-calendar.browser.mjs`, the
existing calendar-service/sync suites, and the personal-schedule browser suite.
The browser suite accepts `PUBLIC_FIXTURES_DIR` for the official HTML exports and
`PUBLIC_SOURCE_FIXTURE` for a public-source snapshot.

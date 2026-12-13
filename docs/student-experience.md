# Personal agenda, local changes and unified schedule search

The public timetable now includes **Shihni javën e përbashkët** under **Orari im**.
It combines saved student groups, teachers and rooms in the existing week/list
views, alongside reservations affecting those selections. Duplicate appearances
of one class are combined while distinct reservations and parallel classes stay
separate. Existing default-schedule choices remain available. `#orari/im` opens
the combined agenda using the selections saved on the receiving device.

**Ndryshimet që nga vizita e fundit** compares confirmed data for the selected
week with a locally saved snapshot of the same saved selections. It displays
before/after details for room/time changes, cancellations, restorations, atomic
class moves and new activities. Each entry links to the activity or its recorded
details. First visits establish a baseline. The baseline stays fixed during the
current page visit, and **Shënoni si të lexuara** acknowledges the current changes.
Reloading compares with the data recorded on the preceding visit.

Snapshots are stored under `faculty-schedule-observations-v1`, limited to four
week/selection combinations and 1,000 activities per combination. They contain
public activity details only, with no account IDs or private recipient lists.
Data is local to the browser/device. Changing saved selections starts a separate
comparison; reordering selections does not. Unconfirmed/offline/partial data is
never recorded as missing activities. An activity disappearing from this week's
results is labelled as no longer shown; that alone does not confirm cancellation
or distinguish a move to another week. Atomic move metadata identifies moves and
shows replacement details when the replacement is in the loaded week.

The unified search finds courses, teachers, student groups, rooms and bookings
in the loaded week without choosing a category first. Results show their type
and context. Exact name/room matches rank first. Regular activities are indexed
from the existing parsed exports; booking results use the existing public weekly
data. Arrow keys, Enter and Escape work alongside ordinary keyboard navigation.
Activity links include the date and an observed activity identifier. Old links
open their schedule with an explanation if the activity has changed or vanished,
instead of fabricating its former details as a current activity.

These controls create no new database queries or polling. Explicitly changing
the viewed date/week continues to use the existing weekly public connection.
The email worker, Firestore rules and booking write paths are unchanged.

Validation covers combined deduplication, roomless/co-taught teaching, confirmed
cancellations, conservative matching, atomic relocation, local persistence,
selection/week isolation, unavailable/corrupt storage, keyboard search, activity
links, offline protection, bilingual mobile layouts and existing listener counts.

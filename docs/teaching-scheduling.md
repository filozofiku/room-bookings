# Department teaching scheduling

Open **Planifikimi i mësimit** in the staff menu. An elevated user can open **Autorizimet**, choose an existing approved staff account, assign its department and select chairperson or secretary. Only elevated users can manage all departments or edit elective-pair permissions. Existing account approval and elevated privileges cannot be changed in this panel.

Department staff first define an activity under **Aktivitetet**, choosing a whole-year cohort such as **Histori-2BA**, teachers, lecture/exercise and compulsory/elective status. Atomic FET student subgroups remain internal resource identities. Staff then reserve individual dates under **Seancat mësimore**, either in one room or online with a link. These sessions publish through the existing timetable, calendar and notification pipeline. They can be edited or cancelled from the same screen. Weekly recurrence is not included yet.

An elevated user opens **Lëndët zgjedhore**, selects a cohort and chooses an exact pair of elective activities. That pair may share student time throughout the configured semester; room and teacher conflicts remain blocked. Permission for A/B and B/C does not permit A/C. Existing imported electives are available alongside newly defined activities. A permission cannot be removed while the pair has overlapping dated or imported sessions; move or cancel the affected sessions first.

Special rooms 102 and 127 and accounts that require approval need an elevated user for this teaching workflow. The ordinary booking approval workflow is unchanged.

## Configuration and imports

Use the existing Firebase project credentials in `GOOGLE_APPLICATION_CREDENTIALS`:

```
node scripts/configure-teaching-indexes.mjs --apply
node scripts/configure-teaching.mjs
node scripts/configure-teaching.mjs --apply
```

Index creation requires Firestore index administration permission; `GOOGLE_OAUTH_ACCESS_TOKEN` can supply an appropriately scoped owner token. The configuration command previews by default, inherits the semester dates from `settings/control`, checks full weekly student-occupancy coverage, and applies one atomic transaction with a private backup in `/tmp`. It creates whole-year cohort mappings, imported elective identities and weekday group indexes. It does not change existing reservations or assign anyone a department role.

After importing a new official timetable or changing semester dates, rerun the configuration command. New teaching reservations stay disabled while the configured timetable version differs from the official version. The CSV importer preserves exact teaching assignments and authorized pairs; it refuses genuine teaching conflicts rather than silently removing their rooms, teachers or groups. The old one-time resource migration refuses to run once teaching sessions exist.

Activities are scoped to one semester and their definitions are immutable. Pair changes and account assignments have immutable audit records. Dated teaching usage and resource locks update atomically with private/public reservations, revisions and notification records. Department lists and session lists are fetched only for the selected department and week, without background polling; account-directory reads occur only when an elevated user opens the access panel.

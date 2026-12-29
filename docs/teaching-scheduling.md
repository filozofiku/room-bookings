# Next-semester teaching plan

Open **Planifikimi i mësimit**. This workspace plans the next semester by weekday. It starts empty: imported activities from the current semester are excluded. Existing dated reservations remain in the live timetable; planning entries do not reserve current dates, publish calendar events or send booking notifications.

An elevated user assigns approved staff accounts under **Autorizimet**, choosing a department and chairperson or secretary role. Assigned staff manage only that department. Elevated users manage every department and the elective-pair permissions. Account approval and elevated privileges cannot be changed in this panel.

For Administrim Publik-3BA, Psikologji-1BA, Psikologji-2BA, Sociologji-1BA, Shkenca Politike-1BA and Shkenca Politike-2BA, choose either the whole year (both student subgroups), **Grupi 1** only, or **Grupi 2** only. Different subgroups may share a time when rooms and teachers differ; a whole-year activity conflicts with either subgroup. Subgroup membership comes from the authoritative resource catalog, and existing whole-year activity definitions are preserved.

Staff add each activity under **Aktivitetet**, with both mandatory course names (**Lënda (emri shqip)** and **Lënda (emri anglisht)**), whole-year cohort such as **Histori-2BA**, teachers, lecture/exercise and compulsory/elective status. Under **Seancat mësimore**, choose a weekday, room, start time and duration: 1, 2, 3 or 4 academic hours, exactly 45, 90, 135 or 180 minutes. The end time is calculated automatically. Start times that cannot accommodate the duration are excluded. All teaching is in person. Room 102 is excluded from planning, and Room 02 is unavailable on Mondays. These restrictions apply to elevated users too.

The session list shows the selected weekday. The weekly preview shows all five weekdays for that department, including overlapping activities in separate lanes. Select a planned session to edit it, or remove it from the plan. The department’s weekly plan is cached while changing weekdays; it reloads only after a change, department switch or explicit refresh.

Elevated users manage **Lëndët zgjedhore** in the horizontal tab bar. Only cohorts with at least two elective activities appear in this panel, and an activity cannot be paired with itself. Compulsory activities are excluded. An exact pair of elective activities for the same cohort may share student time throughout this plan. Room and teacher conflicts remain blocked. Permission for A/B and B/C does not permit A/C. A pair cannot be revoked while its planned sessions overlap; move or remove those sessions first. Elective-pair permissions from the archived current semester do not carry into the new semester; department account access remains in place.

The planning selections exclude Filozofi Politike-2MA, Koha e Re-2MA, Psikologji Klinike dhe Komuniteti-2MA, Psikologji Shkollore dhe Këshillim-2MA, Marrëdhënie Ndërkombëtare dhe Diplomaci-2MA and Sociologji-2MA. First-year master’s groups and exam cohort selections remain available. Existing records are preserved; excluded groups cannot be selected for new planning entries.

## Configuration

With `GOOGLE_APPLICATION_CREDENTIALS` pointing to the existing Firebase project credentials:

```
node scripts/configure-teaching-indexes.mjs --apply
node scripts/configure-teaching.mjs
node scripts/configure-teaching.mjs --apply
```

Index creation requires Firestore index administration permission; `GOOGLE_OAUTH_ACCESS_TOKEN` can supply an owner token. The configuration script previews by default. It derives whole-year cohorts and room restrictions from the resource catalog, builds valid duration ranges from actual period times, and switches to an empty `next-semester-<year>` workspace when moving from dated teaching to planning. It does not import any activities, delete current-semester data or modify existing reservations. The previous configuration is backed up privately in `/tmp` before applying. Re-running configuration preserves the active planning workspace and its staff-created activities.

Planning records are stored separately in `teachingPlans`, with shared weekday locks in `teachingPlanDays`. Resource claims, activity usage and immutable `teachingPlanEvents` audit entries update atomically. Existing dated teaching remains supported by the ordinary cancellation/import code, while the planning interface uses only the next-semester workspace. A future conversion into published dated/recurring semester activities requires a separate publishing step; it is not performed automatically.

New activities require non-blank Albanian and English names, each up to 120 characters. The names are saved separately and copied to planned sessions. The selected interface language determines which name is displayed. Older activities without an English name retain their Albanian fallback; existing names are not automatically translated.

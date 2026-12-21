# Sunday school as its own section, and service attendance

Sunday school becomes its own part of MannaScript, with departments, classes, a weekly report, and promotion Sunday. It covers every age, adult classes included. Groups goes back to being a simple roster for ministries, committees and teams. Run after sortable-tables and visitation-fixes. No em dashes in any UI text.

## What stays and what changes in the data

Keep the existing tables. Sunday school classes are already `group` rows of kind `class`, with `group_member` (teacher = leader, helper = assistant, student = member) and `group_attendance`. Build on them, no parallel class table.

New in a migration:
- `ss_department`: name, sort order, `audience` (`children`, `youth`, `adult`), optional age or grade range used for promotion, active.
- On `group` (classes only): `department_id`, optional `age_min`/`age_max` or `grade_min`/`grade_max`, optional `gender` (`male`, `female`, blank for mixed), `room`.
- On `person`: optional `school_grade` with the school year it applies to (grade moves up with the school year, so store the grade and the year it was set, and compute the current grade).
- `ss_report`: one row per class per Sunday. Date, enrolled (snapshot at submit), present, visitors, Bibles brought, offering amount, note, submitted by and when, edited by and when. Unique on class and date.
- Group kind `class` moves out of the Groups list into Sunday school. Existing sample class data carries over.

## Departments and classes

- **Defaults on a new install** (all editable, any can be removed): Nursery, Beginners (ages 4 to 5), Primary (grades 1 to 3), Juniors (grades 4 to 6), Teens (grades 7 to 12), and **Adults**. Adults has no age range.
- **Adult classes** are by choice, not by age: Men's class, Ladies class, Young married, Seniors, Couples, whatever the church has. Nobody is placed in an adult class automatically and promotion never moves anyone between adult classes. Members and attenders over 18 can be enrolled in one adult class (or none).
- A class has a teacher, helpers, and substitutes (a substitute is an assistant row with dates). Teachers and helpers can be people without a user account.
- **Sunday school page** (`/sunday-school`): departments in order, each with its classes as cards showing teacher, room, enrolled, and last Sunday's present count. One "Not in a class" link per department audience: members and attenders who are not enrolled anywhere, which is an outreach list, especially for adults.

## The weekly report (the record board)

- **Teacher's phone view, "My class"** (`/sunday-school/my-class`, needs `ss.class` for their own class or `ss.edit`):
  - Today's date preselected. The class roll with large tap targets; tap marks present.
  - "Add a visitor": first and last name (and optionally phone and parent's name for children). Creates a person with Visitor status, first visit today, how they came "Sunday school, [class]", and marks them present. Searches existing people first so a returning visitor isn't duplicated.
  - Bibles brought (number), class offering (amount), a short note. Submit.
  - Works for the last 14 days so a teacher can finish a report later.
- **Superintendent's Sunday view** (`ss.edit`): every class for a date, with which classes have reported and which haven't, and they can enter a report for any class.
- **The Sunday school report** (on screen and as a Typst PDF in the church's branding): per class and per department, enrolled, present, visitors, Bibles, offering, with department and church totals, compared with last Sunday and the same Sunday last year. This is the record board. Add it to Reports.
- **The class offering is for the report only.** Say so on the form: "For the Sunday school report. The money is counted with the church offering." Nothing creates gifts, so the treasurer never counts it twice.
- **Absentees:** anyone enrolled who has missed 3 Sundays in a row (the class reported on those Sundays) appears on that teacher's "Missing lately" list in My class and on the superintendent's view, with a one-tap "Assign a visit" that uses the normal follow-up assignment. The number 3 is a church setting.

## Promotion Sunday

- A church setting for the date (default: the first Sunday of September).
- **Proposal:** for children and youth departments, MannaScript proposes each student's class for next year from their age or grade and the class rules (gender included). Students without a birth date or grade are listed separately as "Can't place: add a grade or birth date". Adults are never proposed.
- The superintendent reviews the list, changes any line, and applies it on or after the date. Applying ends each old class membership on the day before and starts the new one, in one audited transaction, so class history is kept.
- Graduating seniors (finished grade 12) are proposed to leave Teens; the superintendent picks an adult class or none.
- School grades advance on their own each school year from the stored grade and year.

## Service attendance (head counts)

Separate from Sunday school: a raw number for each church service, so the church can say how many were there Sunday morning.

- **Services** (Settings, Church details, new "Services" card, `admin.settings`): name, day, time, active. Defaults: Sunday school (Sunday 9:45 am), Sunday morning (Sunday 10:45 am), Sunday evening (Sunday 6:00 pm), Wednesday evening (Wednesday 7:00 pm). Special meetings (a revival night, a fellowship) are added on the count form as "Other" with a name, without changing the service list.
- **Data:** `service` (name, weekday, time, active, sort order) and `service_count` (service or special name, date, total, optional count of children and of visitors, note, entered by and when, edited by and when). Unique on service and date. Audited.
- **The count form** (`/attendance`, phone friendly, for an usher in the back): the date preselected to today, the service preselected to the one nearest now, one big number field for the total, and two optional smaller fields (children, visitors) plus a note. Save. Editing a count later keeps the history.
- **The Sunday school total** for that date comes from the Sunday school reports, so nobody counts Sunday school twice. The Sunday school service is shown read-only with the reported total once classes have reported (an usher can still enter a head count if classes didn't report).
- **Permissions:** new `attendance.record` (enter and edit counts) and `attendance.view` (see the reports). Give both to Administrator, Pastor and Clerk, and `attendance.record` to a new optional "Usher" role that can do nothing else. Add them to the roles screen.
- **Attendance report** (Reports and `/attendance/report`): each service by week, with the 4-week and year averages, the high and low, and the same week last year. Month and year totals and averages. One simple line chart per service. Also on the dashboard: "Last Sunday: 142 morning, 87 evening" with the change from the week before.
- **Navigation:** this makes Attendance real. A new sidebar group **Attendance** (or the "Services and events" group if coming-soon has landed): "Record a count" (`attendance.record`) and "Attendance report" (`attendance.view`). Remove the Soon flag from Attendance; Events and Check-in stay Soon.
- **Checks:** unit tests for averages and the same-week-last-year match; integration test that an Usher can record but sees nothing else; Playwright on a 400px phone entering a count. Seed 26 weeks of realistic counts for the demo.
- DECISIONS.md: "Service attendance is a head count per service, not a roll; Sunday school's number comes from the class reports (December 2026)."

## Navigation and permissions

- New sidebar group **Sunday school** (icon: book-open) after People: "Classes" (`/sunday-school`), "My class" (teachers), "Sunday report" (`ss.edit`), "Promotion" (`ss.edit`). Permissions stay `ss.view`, `ss.edit`, `ss.class` as they are.
- Groups (People, Groups) lists only ministry, committee, team, visitation and other. Its filter chips drop "Sunday school class".
- Global search: class names are not people, so they are not in search, but a person's result shows their class.

## Person and household pages

- A person's page gets a Sunday school line: their class, teacher, and attendance over the last 13 Sundays as a simple row of dots (present, absent, no report that week).
- A child's household page lists each child's class.

## Checks

- Unit tests: promotion proposal by grade, by age, by gender, missing data; grade advancing with the school year; absentee rule only counts Sundays the class reported; enrolled snapshot.
- Integration: a teacher with `ss.class` can report only their own class and only within 14 days; a visitor added in My class becomes a Visitor with the right first visit; applying promotion ends and starts memberships in one transaction and is audited.
- Playwright: teacher on a 400px phone takes roll, adds a visitor, submits; superintendent sees the class as reported; the Sunday school report PDF renders with totals.
- Seed demo data: all default departments, two adult classes (Men's and Ladies), 8 Sundays of reports with realistic numbers.
- docs/PRD.md: replace the Sunday school lines with this design. DECISIONS.md: "Sunday school is its own section built on groups of kind class; adult classes are by choice and never promoted; the class offering is reported, not recorded as giving (December 2026)."

## The MCP server (it already exists by the time this runs)

Add read tools, permission-checked like the pages: `list_classes` (departments, classes, teachers, enrolled), `sunday_school_report` (a date or range: per class and department totals, compared with last week and last year) and `attendance_report` (service head counts by week, averages, same week last year). Add one write tool, `record_service_count` (needs `attendance.record`, audited with source mcp). Class rolls and the class report stay out of MCP writes in v1. `list_groups` no longer returns classes. Update docs/MCP.md.

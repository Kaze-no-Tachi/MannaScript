# MannaScript PRD

Dec 17, 2026 · Jeremy Roman

## Overview

MannaScript is a web-based church management system that keeps the church book: the membership roll, salvation and baptism records, giving by envelope number, and Sunday school. A church can self-host it in Docker or let us host it.

**Problem.** Small churches are stuck between Servant Keeper-style Windows desktop software and cloud ChMS products built for large churches (small groups, kiosks, worship planning). What a church of 50 to 500 actually needs is an accurate roll, a clerk-friendly record of how each member was received and dismissed, clean giving records, and year-end statements, without handing member and giving data to a vendor they don’t know.

**Primary users.** Church clerk, treasurer or financial secretary, counters, pastor, Sunday school superintendent and teachers. Members get directory access in a later phase.

**Positioning.** The church book, kept the way Baptist clerks have always kept it, on a modern web app the church can run on its own server. The name ties to Exodus 16:32-33: the omer of manna laid up “to be kept for your generations.”

## Goals and non-goals

Version 1 succeeds when a church can retire its paper church book or Servant Keeper and run membership and giving in MannaScript alone.

**Goals for v1**

1. A clerk can add a new member, with household, photo, and how they were received, in under 2 minutes.
2. A counter can enter a Sunday’s envelopes in one sitting from the keyboard, and the batch must balance to the deposit before it closes.
3. The treasurer can produce year-end contribution statements for every giving unit in one run.
4. Self-host is one `docker compose up`, with backups on by default.
5. Import from Servant Keeper exports and CSV, so no church re-keys its roll.
6. Giving amounts are never visible to anyone without a giving permission.

**Not in v1**

- Online giving or card processing (record gifts only)
- Check-in kiosks and child security labels
- Worship and service planning
- Church website (Tentmaker covers this)
- General ledger or fund accounting beyond contribution records
- Bulk email and SMS campaigns

## Deployment

One codebase ships two ways: a self-hosted Docker stack and a hosted instance we run. Mobile is a low priority.

**Self-hosted (Docker)**

- `docker-compose.yml` with two services: the app container and Postgres. Photos and backups live on named volumes.
- All server config through environment variables (base URL, backup target). Email (SMTP) is set up on the admin settings screen and is optional; without it, password resets go through an admin-generated reset link.
- Database migrations run automatically on container start. Updating is `docker compose pull && docker compose up -d`.
- Nightly backup on by default: a Postgres dump plus a photo archive to the backup volume, with an optional S3-compatible target (Backblaze B2, Cloudflare R2). Keep 30 days.
- One-click restore from the admin screen, plus a full export (CSV and photos as a zip) so a church can always leave with its data.
- Runs on a small VPS or a church office mini PC; target footprint under 1 GB RAM. A church server on the internal network only works inside the building: QR links on visit sheets, visit links, check-in, calendars and the member portal all need the app reachable from outside, so internet hosting is the recommended setup.

**Hosted (the plan for Maranatha)**

- Maranatha runs on a VPS, not a server in the church building: a building outage, fire or theft no longer takes the records with it, and the app is reachable for visitation teams and future public features.
- The same Docker stack on an Ubuntu VPS, with no inbound ports: Cloudflare in front for DNS and filtering, and a Cloudflare Tunnel to the app. Caddy with its own TLS stays available for churches not on Cloudflare.
- Cloudflare Zero Trust (Access, Google as identity provider) protects SSH and admin tools only. It does not sit in front of the app; the app does its own sign-in so it works the same self-hosted.
- Off-site backups are encrypted (age) to R2 or B2, the private key is kept offline, a health check is monitored from outside, and a restore drill runs quarterly.
- Each church gets its own database for clean isolation and easy export or hand-off to self-hosting. Hosted adds managed backups, TLS and email delivery.
- Runbook: `docs/DEPLOY.md`. Prompt: `prompts/deployment.md`.

**Mobile**

- Low priority. v1 is a responsive web app that works in a phone or tablet browser; no PWA or native app work is scheduled.
- If mobile moves up later, the API is designed so a PWA or native app needs no backend changes.

**Sign-in**

- Email and password with TOTP two-factor, plus optional Google sign-in (only for existing users; no sign-up through Google) and passkeys. A passkey with fingerprint, face or PIN counts as two-factor; Google sign-in alone does not. Who must use two-factor is an administrator setting: everyone whose role can see giving by default on new installs, no one, or everyone; it can also be required for one account, and anyone can turn it on for themselves.
- Session timeout configurable per role; giving roles default to 30 minutes idle.

## Access control (ACL)

Access is role-based, built from granular permissions, and enforced at the API layer so the web app, PWA, exports and reports all obey the same rules. Built-in roles cover most churches; an admin can clone one into a custom role.

| Role | Members | Spiritual records | Pastoral notes | Giving entry | Giving history and statements | Sunday school | Users and settings | Visitation | Service attendance |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Administrator | Edit | Edit | None | None | None | Edit | Edit | Record | Record and report |
| Pastor | Edit | Edit | Edit | None | View | View | None | Record | Record and report |
| Clerk | Edit | Edit | None | None | None | View | None | Record | Record and report |
| Treasurer | View | None | None | Edit | Edit | None | None | View | None |
| Counter | Name and envelope only | None | None | Open batch only | None | None | None | None | None |
| Superintendent | View | View | None | None | None | Edit | None | View | None |
| Teacher | Own class only | None | None | None | None | Own class attendance | None | Own class | None |
| Deacon (read-only) | View | View | None | None | None | View | None | View | None |
| Visitation team | View | Salvation from a Saved visit only | None | None | None | None | None | Record | None |
| Usher | None | None | None | None | None | None | None | None | Record only |

**Rules**

- Giving data is invisible without a giving permission: no totals on member profiles, no giving columns in search, exports or the directory.
- Administrator is a technical role and does not see giving or pastoral notes by default. A church can grant both to one person, but it takes two separate grants.
- Pastoral notes (counseling, discipline) are visible only to roles granted that permission; they never appear in exports.
- Counters see only the batch they are entering; they cannot look up a member’s past giving.
- Teachers see only their own class roster and attendance.
- Ushers enter service head counts (`attendance.record`) and see nothing else, not even the attendance report (`attendance.view`).
- Visits are read by anyone who can see the person; recording them needs the visitation permission (Pastor, Clerk, Administrator, Visitation team). A Saved visit writes the salvation record even for the Visitation team, which otherwise cannot edit spiritual records.

**Audit log**

- Every create, update and delete on people, membership events, spiritual records and contributions is logged with user, time, and before and after values.
- The log is append-only; no role can edit or delete it.
- Closed giving batches are locked. Reopening one requires the Treasurer role and a written reason, which goes in the log.
- Logins, failed logins, exports and statement runs are logged too.

## Members

The person is the center of the system. Membership, salvation and baptism are dated events on that person, not checkboxes, so the church roll can be rebuilt as of any date.

**Person record**

- Name, preferred name, photo, birth date, gender, phone, email, address (inherited from household unless overridden), custom fields.
- Status: Member, Non-resident member, Attender, Visitor, Prospect, Former member, Deceased.
- Photos: one per person plus one per household for the pictorial directory. Uploaded from phone or desktop, cropped in the browser, thumbnails generated on the server.

**Households and family links**

- A household holds the shared address, home phone, household photo, and the default giving unit (envelope ID).
- Each person belongs to one household with a role: head, spouse, child, other.
- Relationships are separate person-to-person links (spouse, parent and child, sibling, guardian, grandparent) and can cross households, so grown children who move out stay linked to their parents.
- Moving a person to a new household (marriage, leaving home) is one action that keeps their history.

**Membership events (the church roll)**

- Received: date and how, using the clerk’s wording: *By experience and baptism*, *By letter*, *By statement*, *Restored*. For a letter, record the church it came from.
- Dismissed: date and how: *By letter* (to which church), *Death*, *Exclusion*, *At own request*.
- Each event can carry the business meeting date it was voted on.
- Generate a letter of transfer as a PDF when a member is dismissed by letter.

**Spiritual records**

- Salvation: date, place (service, visitation, home), who led them to the Lord, notes. Recorded for anyone, including visitors who never join.
- Baptism: date, church (this church or the name of another), who baptized them, notes. A person is baptized or not: there is no rebaptism, and a baptism at another church is just a baptism record with that church's name. Spiritual records lists members received by experience and baptism whose baptism is not recorded (missing data for the clerk).

**Lists and reports**

- Search and filter by any field; save filters as lists (shut-ins, new members this year, no attendance in 8 weeks).
- Church roll as of a date.
- Annual clerk’s report: received by baptism, by letter, by statement; dismissed by letter, death, exclusion; net change.
- Pictorial directory as PDF, and the in-app directory with photos.
- Birthdays and anniversaries for the bulletin.

**The Reports page** is in sections: Church book, Outreach, Attendance, Giving, People, then My reports (custom reports). Each standard report opens on screen with a date range (This year, Last year, Last 12 months, a custom range), sorts by its headers, and saves as CSV and as a PDF in the church's branding. A report whose data someone can't see isn't listed for them and is refused by every route (page, JSON, CSV, PDF, MCP); columns they can't see are left out with a line saying so. Running a giving report is audited, and so is every export. Charts (inline SVG that prints, never pies) only where a trend matters.

- **Church book** (people.view): the roll on the last day of the range, members and non-resident members, with totals; received and dismissed by month and method with net growth against the same months a year earlier and a trend line; the annual clerk's report as before.
- **Outreach** (people.view; salvation and baptism counts need spiritual.view): salvations and baptisms here by month and year beside the same month a year earlier; the visitor funnel (of visitors whose first visit falls in the range: came back, saved, baptized, joined, with the median days from the first visit and from the step before, and each count opening the list of those people); visitation activity by worker and week (visits, outcomes, and each worker's follow-ups open and overdue today).
- **Attendance:** the attendance report (attendance.view, as before); Sunday school by class and department over the range and Missing lately across every class (ss.view); the Sunday school report for one Sunday, as before.
- **Giving** (giving.view only): each fund by month beside last year; giving units who gave, by month; faith promise pledged against given; first-time givers; "Givers to check on" (gave in the year before the last 90 days and nothing in the last 90 days), headed "For pastoral care, not collections."
- **People** (people.view): birthdays and anniversaries; Missing information (members and attenders with no birth date, address, phone or email, and members with no baptism record), each gap linking to the person's Edit page.

**Custom reports**

- Build your own report (`/reports/new`, for anyone who can see people, giving or attendance): what it lists (People, Households, Gifts, Visits, Spiritual records, or Attendance service counts; only subjects the person may see are offered), the same filters as the lists (status, tags, group or class, age, birthday month, household role, a custom field) plus missing information and a date with a relative range ("This year", "Last 90 days") that moves with time, the columns in order (drag them, or Up and Down), an optional group with counts and sums, and a sort. The preview shows the first 50 rows, the totals and the row count as it is built.
- Saved reports have a name and an optional description and appear under My reports; shared with roles, they appear under Church reports for those roles. Only the owner changes or deletes one; anyone it is shared with can save a copy of their own.
- Each run is fresh, for whoever opens it: a subject they can't see is refused, and columns they can't see are left out with a line saying so ("1 column is hidden because you can't see giving."). Grouping or sorting by a hidden column is left out too. Pastoral notes are never a column. Running a report with giving columns is audited (who, which report, how many rows); every CSV, PDF and label export is audited.
- Output: on screen (sortable), CSV, the branded PDF (landscape past six columns, the report's name and date range in the header, page numbers), and mailing labels on Avery 5160 for People and Households reports (one per household by default, "The Demoford Family", or one per person).
- No SQL editor: reports are built only from a whitelist of fields per subject.

## Visitors and visitation

Members and visitors stay one people table, but get separate pages, so a visitor's path from first visit to joining keeps all of its history on one person.

**Pages**

- **Members:** the church roll only (members and non-resident members). Former members and the deceased are one filter away.
- **Visitors:** visitors, prospects and attenders, sorted by who needs follow-up. Columns: first visit, times visited, last contact, assigned to, next step. The one-step join form works from here, so a visitor moves to Members with their history intact.

**Visitation records (built; see prompts/visitation.md)**

- Each contact is logged on the person or the household: date, who went, outcomes (visited, not home, left a card, gospel presented, saved, invited to church, prayed with, phone call), how it came about (visitation night, phone call, church service, bus route, other), a note, and the next step with a due date and an assignee. The person keeps the current follow-up, which Assign can change without a visit.
- Recording "saved" writes the salvation record in the same save (date, place, who led them to the Lord). Someone already saved gets no second record; the visit is marked as a profession of assurance.
- Visitation notes are visible to anyone who can see people. Only pastoral notes are locked.
- The Visitation team role (people.view and visitation.log) records visits and sees people, and nothing of giving, pastoral notes or the church book.
- Dashboard cards: visitors not contacted in N days (a church setting, 7 by default); saved but not yet baptized; my follow-ups.
- The visitation sheet: a printable PDF of everyone with a follow-up, grouped by assignee, for one team or one ZIP code, with blank lines for notes. The same list on screen opens each person straight into Record a visit.
- Bus riders and new Sunday school enrollees can show up on the Visitors page as prospects later.

**Visitation teams (built; see prompts/visitation-teams.md)**

- **Workers are people, not users.** Anyone in the church book (member or attender) can be marked a visitation worker, with an optional phone and email for visitation messages (blank uses their own). A person linked to a user with visitation.log is a worker without the mark. Being a worker opens nothing in MannaScript. Any living member or attender can be assigned a visit (never a visitor or prospect); assigning someone marks them a worker. Every assign picker is a type-ahead over everyone, with workers and team members listed first.
- **Teams are groups** of kind "Visitation team": the members are the workers, the leaders lead the team.
- **Assignments go to a worker or a team.** Every "assigned to" (Visitors, follow-up lists, the visitation sheet, the dashboard, menu badges) shows the person's or team's name. "Assigned to me" covers the user's own person and their teams. Who went on a visit is picked from the workers, or typed in.
- **My visits** (`/visits/mine`), built for a phone: my stops and my teams' stops, grouped by tonight, this week and overdue, each with names, household, address with Directions, tap-to-call phone, why, the last visit and its note. Never pastoral notes or giving; salvation and baptism only with spiritual.view. Record visit fills in today and who went. The landing page for users whose only role is the Visitation team.
- **Visit links** for workers without an account: a leader sends a link (`/v/<token>`, random, stored hashed) covering one worker's chosen stops until a time the leader picks (11:59 pm that day by default, at most 7 days), revocable at any time. It shows only name, address and directions, phone, why, and the household's first names: no notes, spiritual status, giving, other people or search. Reports from a link wait as pending in "Visit reports to review" until a visitation leader approves (writing the visit, and a Saved salvation, through the usual path), edits or rejects them. Rate limited, audited (creation, opens once an hour, reports, revokes), sent with noindex, no-store and no-referrer.
- **Visit sheet** (replaces the 4 by 6 visitor cards): half-letter, two to a letter page, one side only. Top half: church logo and name, the person's name large, household, address in big print with phone, why, last visit. Bottom half: the report (date, who went, outcome boxes, note lines) and a QR code that is a visit link: anyone holding the sheet can report the visit without signing in until the time chosen when printing (11:59 pm tonight by default, at most 7 days), printed under the code. One link per assignee (a team's leader stands in for the team), reused on a reprint; stops with nobody assigned share a link whose report asks the reporter's name. Printing makes links, so it needs visitation.log. Body text at least 12 pt, the name at least 20 pt. Printed from a person's page, Visitors, the follow-up lists, My visits and the visitation night sheet; one audit row per print naming everyone.

## Giving

Giving is recorded by envelope ID in balanced batches, and every gift belongs to a giving unit, which is what the year-end statement is addressed to.

**Giving units and envelope IDs**

- A giving unit is usually a household; an individual can be split out (a working teen, a widow living with family).
- Each unit has one active envelope ID, unique within the church. Envelope numbers are reassigned yearly when boxes are ordered; the history keeps the number in use on each gift date, so old reports stay correct.
- A retired number is not reissued in the same calendar year.
- Bulk-assign or import the new year’s numbers from the envelope vendor’s list.

**Funds**

- Church-defined funds: Tithes and offerings, Missions (faith promise), Building, Benevolence, and designated funds.
- Each fund has a deductible flag; non-deductible funds (for example, a gift designated to a specific individual) stay off statements.
- Faith promise: record each unit’s annual commitment and show progress against it (gifts to the fund marked as the faith promise fund, in that year), on the giving unit page and in a faith promise report.

**Batch entry**

- A batch is one count (usually one service). The counter enters the expected cash and check totals first.
- Keyboard-first entry: envelope ID, then amount per fund, then method (cash, check with check number, other). The name appears as soon as the envelope ID is typed, to catch typos.
- Loose cash and unidentified gifts go to an anonymous line.
- The batch closes only when entries equal the counted totals. Optional second-counter sign-off.
- No bank account or routing numbers are stored; check number only.
- Deposit report per batch for the bank deposit slip.

**Single gifts**

- Record a gift (Treasurer): one gift outside any offering, such as a check in the mail. It counts at once, shows as Direct, and is listed under Gifts outside offerings for matching to bank deposits. Record an offering is the counted-totals screen for a service.
- Member and household pages carry a Giving panel for giving roles: the unit and envelope, this year by fund, pending gifts, last gift, faith promise, the last five gifts, and the giving actions, or Set up giving when there is no unit.
- A statement for one giver can be issued any time, for a calendar year or a date range, and is kept exactly as issued.

**Noncash gifts**

- Record a description of the property and the date. The church does not assign a value; the statement describes the item only.
- The Treasurer can note the donor's own estimate as a range. Over $500 the gift shows that the donor files Form 8283; over $5,000, that the donor needs a qualified appraisal, the church signs the Donee Acknowledgment (Form 8283 Section B, Part V), and the church files Form 8282 if it sells the item within three years.

**Statements**

- Year-end statements for every unit, as PDF for printing and by email where an address exists. Quarterly statements optional.
- The statements page shows the January 31 target for mailing, with days left, and warns about offerings still open. Each run keeps every statement exactly as issued for reprinting; a unit's page has a statement preview and its issued statements.
- Statements meet the written acknowledgment rules of IRC 170(f)(8): church name, amount of each cash gift, description of noncash gifts, and the statement that no goods or services were provided other than intangible religious benefits (wording is editable per church).
- If the church records a gift over $75 that bought something (a banquet ticket), flag it for the quid pro quo disclosure under IRC 6115, and offer a printable receipt with the disclosure as soon as the gift is entered. Insubstantial benefits (Rev. Proc. 90-12: the 2% and low-cost logo item tests, figures adjusted yearly) are not flagged; intangible religious benefits never are.

**Reports**

- Giving by fund for any period, with month and year comparison.
- Giving unit history (Treasurer and Pastor only).
- Batches and deposits by date.

## Sunday school and later modules

Sunday school ships in phase 2 because it depends on a clean people list; the other modules follow once membership and giving are proven.

**Sunday school**

Sunday school is its own section (Sunday school in the menu, after People), for every age, adult classes included. Classes are groups of kind "class" underneath, so a class keeps its roster, roster PDF, emails and history; the Groups list is for ministries, committees, teams and visitation teams.

- **Departments** (editable; any can be removed): Nursery, Beginners (ages 4 to 5), Primary (grades 1 to 3), Juniors (grades 4 to 6), Teens (grades 7 to 12) and Adults. Each is for children, youth or adults, with an optional age or grade range used for promotion.
- **Classes** have a department, a room, optional class rules (age or grade range, boys or girls), a teacher, helpers, and substitutes (a substitute is a helper for the dates given). Teachers and helpers can be people without a user account. Adult classes (Men's class, Ladies class, Young married, Seniors) are by choice: nobody is placed in one automatically and promotion never moves anyone between them.
- **The Sunday school page** shows departments in order, each class as a card (teacher, room, enrolled, last Sunday's present count), and "Not in a class" for children, youth and adults: members and attenders enrolled nowhere, an outreach list.
- **My class** (the teacher's phone view): the roll with large tap targets, Add a visitor (searches the church book first; a new visitor is a Visitor with that day as first visit, and a child's parent can be added with a phone), Bibles brought, the class offering and a note, then Send. Teachers can enter or change a report for today and the 14 days before. "Missing lately" lists students absent on each of the last 3 Sundays the class reported (a church setting), with Assign a visit, the normal follow-up assignment.
- **The class offering is for the report only.** The form says "For the Sunday school report. The money is counted with the church offering." Nothing creates gifts, so the treasurer never counts it twice.
- **Sunday report** (the superintendent): every class for a Sunday, which have reported and which have not, and a report can be entered for any class.
- **The Sunday school report** (Reports, on screen and as a PDF in the church's branding): per class and per department, enrolled, present, visitors, Bibles and the class offering, with department and church totals, compared with last Sunday and the same Sunday last year. Enrolled is the number of students when the report was first sent.
- **Promotion Sunday** (a church setting, default the first Sunday of September): MannaScript proposes each child's and youth's class for next year from their grade or age on that day and the class rules (gender included). Students without a grade or birth date are listed as "Can't place: add a grade or birth date". Graduating seniors are proposed to leave Teens; the superintendent picks an adult class or none. The superintendent reviews, changes any line and applies it on or after the date: each old class membership ends the day before and the new one starts, in one audited transaction. School grades are stored with the school year they were set in and move up on their own.
- **On people's pages:** a person's page shows their class and teacher, what they teach, their school grade, and the last 13 Sundays as dots (present, absent, no report that week). A household page lists each person's class, and a person's search result shows their class.
- **Permissions:** ss.view sees classes, the report and Not in a class; ss.edit (the superintendent) changes departments and classes, reports for any class and runs promotion; ss.class (the teacher) takes the roll and reports for their own class.

**Service attendance (head counts)**

- A head count per service, not a roll. Services are set in Settings › Church details › Services (name, day, time, on or off, order); defaults Sunday school 9:45 am, Sunday morning 10:45 am, Sunday evening 6:00 pm, Wednesday evening 7:00 pm. A special meeting (a revival night, a fellowship) is counted under Other with its name, without changing the list.
- Record a count (`/attendance`, for an usher at the back on a phone): today's date, the service nearest now, one big total, optional children and visitors, and a note. One count per service per date; saving again corrects it, and the old number stays in the history.
- Sunday school's number comes from the class reports (the sum of each class's present count). Once any class has reported for a date, its head count is read-only; an usher can still count it when no class reported.
- Attendance report (`/attendance/report`, also in Reports): each service by week, the 4-week and year averages, the high and low, the same week last year (52 weeks back, same weekday), month and year totals and averages, one line chart per service, and special meetings. The dashboard says "Last Sunday: 142 morning, 87 evening" with the change from the week before.
- Permissions: `attendance.record` and `attendance.view` (Administrator, Pastor, Clerk), and an Usher role with `attendance.record` only. MCP: `attendance_report` and `record_service_count`.

**Later**

- Bus routes: riders, captains, and Sunday ridership. Bus routes, riders and Saturday visiting for each route, with each Sunday's rider count.
- Visitation: moved to phase 3 (see Visitors and visitation).
- Member self-service: directory, update own contact info, view own giving. Member portal: members sign in on the church website (through Tentmaker) to see the directory, update their own address and phone, and see their giving (Phase 6, Tentmaker work).
- Prayer list integration with Without Ceasing. The church prayer list: requests, answers, and who has been prayed for. Members see the list through the member portal.
- Events: a church calendar of services, revival meetings, fellowships and special days. Events can publish to the church website through Tentmaker (Phase 6, Tentmaker work).
- Check-in: check children into nursery and classes with a printed name tag and a matching pickup tag for the parent.
- Serving schedule: who is serving in the nursery, as ushers, in music and on the sound board each week, with reminders sent ahead.
- Plan a visitation night: pick the people who have not been visited in a while, grouped by area, and split them among the teams going out that night (Phase 5).
- Missionaries: the missionaries the church supports: monthly support amounts, field, furlough dates and prayer letters, tied to faith promise.
- Email and text: send an email or text to a group, a class, a saved list or the whole church, with replies kept on each person's record.
- These planned features show in the menu now, marked Soon, each opening a short Coming soon page; a church setting hides them (see `src/lib/nav.ts`).

## Data model

The person is the hub: households, relationships, membership events and spiritual records hang off them, giving units connect a household to its contributions, and enrollments connect people to classes.

![Core data model](data-model.png)

```mermaid
erDiagram
  HOUSEHOLD ||--o{ PERSON : contains
  PERSON ||--o{ RELATIONSHIP : "linked to"
  PERSON ||--o{ MEMBERSHIP_EVENT : "received / dismissed"
  PERSON ||--o{ SPIRITUAL_RECORD : "salvation / baptism"
  HOUSEHOLD ||--o{ GIVING_UNIT : "gives as"
  PERSON |o--o{ GIVING_UNIT : "or gives alone"
  GIVING_UNIT ||--o{ ENVELOPE_ASSIGNMENT : "has number per period"
  GIVING_UNIT ||--o{ CONTRIBUTION : makes
  FUND ||--o{ CONTRIBUTION : receives
  BATCH ||--o{ CONTRIBUTION : groups
  CLASS ||--o{ ENROLLMENT : has
  PERSON ||--o{ ENROLLMENT : "enrolled in"
  ENROLLMENT ||--o{ ATTENDANCE : records
```

Contributions keep the envelope ID in use on the gift date, so changing a unit’s number next year never rewrites old statements.

## MCP (AI assistants)

A pastor or staff member can work with MannaScript from Claude or another MCP client ("who hasn't been visited in two weeks?", "record that we visited the Smiths tonight, not home"). Setup and the tool list: `docs/MCP.md`.

- **Acts as the signed-in user,** with exactly that user's permissions, through the same service functions the pages use. If a page would not show it to that user, a tool does not return it.
- **Off by default, twice:** an administrator turns it on (Settings › Church details › Integrations, which says in plain words that tool results go to the AI service), and each user connects their own client.
- **Sign-in:** OAuth 2.1 (code flow with PKCE, dynamic client registration, the standard metadata), through MannaScript's normal sign-in and two-factor; scopes `mannascript:read` and `mannascript:write`. Personal access tokens (at most 90 days) for local clients. Settings › My account › Connected apps lists each connection with Disconnect; administrators can end anyone's. Disabling or deleting a user ends their tokens.
- **Never exposed:** pastoral notes (even to the pastor), full exports and backups, user, role and settings administration, imports, any delete or void, and any write to money.
- **Read tools:** people search, a person, a household, the visitor lists, my visits, birthdays and anniversaries, the church roll, groups, giving summaries and fund totals (giving.view), offerings status, recent changes, the attendance report (attendance.view). Spiritual status and giving fields appear only with their permissions.
- **Write tools,** each the same path as its page: record a visit, assign follow-up, add or remove a tag, add a visitor with a household, record a salvation or baptism, record a service head count (attendance.record). Nothing that deletes, voids, merges, moves money or changes membership status.
- **Help for the model:** a `church_overview` resource and the prompts `weekly_follow_up`, `visitation_night_plan` and `giving_report` (giving.view).
- **Safety:** every call writes an audit row (source mcp, the user, the tool, the record ids, never the response); rate limits per user and per token; result size caps with paging; HTTPS required except on localhost.

## Security, privacy and data

Member, salvation and giving records are the most private data a church keeps, so the defaults are locked down and the church always owns and can export its data.

- TLS everywhere. The Docker stack ships with a reverse proxy option (Caddy) that gets certificates automatically.
- Passwords hashed with Argon2; two-factor available to everyone and required as the church chooses (administrator setting).
- No Social Security numbers, bank account numbers or card numbers are collected anywhere in the product.
- Photos are served only to signed-in users with directory access; no public URLs.
- No telemetry from self-hosted installs unless the church opts in.
- Import: Servant Keeper export, generic CSV with a column mapper, and a dry-run preview before anything is written.
- Export: full CSV plus photos as a zip at any time, and a documented REST API.
- Accessibility: large type option and high contrast for older clerks and treasurers; everything works from the keyboard.

## Phases and decisions

Membership, access control and giving records come first because everything else hangs off a clean people list; giving entry follows in phase 2.

1. **Phase 1, the church book:** ACL and audit log, people, households, relationships, photos, membership events, spiritual records, directory, imports, giving records (giving units, envelope IDs, funds, imported giving history, giving history and fund reports), Docker packaging and backups.
2. **Phase 2, giving entry:** batch entry, year-end statements, faith promise. Goes live as soon as it is ready, mid-year if needed: at cutover, import year-to-date giving from Servant Keeper so the year’s statements still come from MannaScript alone.
3. **Phase 3, Sunday school and visitation:** classes, enrollment, attendance, attendance board; visitation records and the visitor follow-up lists.
4. **Phase 4, groups, tags and deposits:** groups of every kind (Sunday school classes become one kind, alongside ministries, committees and teams), free-form tags on people and households with tag search, and bank deposits with a deposit slip. Grouped navigation with one Settings area, icons and to-do counts on the menu come first. Then church branding (logo, name, tagline, colors and contact block on every printed piece, starting with the pictorial directory) and printable visitor cards for visitation workers. Prompts: `prompts/navigation.md`, `prompts/groups-tags-deposits.md`, `prompts/church-branding.md`.
5. **Phase 5, group visitation planning (planned, to be designed):** the system picks people who haven't been visited within a set number of days (visitors, shut-ins, absent members) and splits them into stops for each visitation team by nearness, in a sensible driving order, with the list on the visitation night sheet. A map appears only here, on the planning screen; no general congregation maps. Open questions: geocoding (the free US Census geocoder sends only addresses out and would be an opt-in setting), where map tiles come from, and whether grouping by ZIP and street is good enough without a map.
6. **Phase 6, Tentmaker integration (planned):** events with sign-ups and attendance published to the church's Tentmaker site, and a member portal reached through Tentmaker, where members update their own contact details and get their own giving statement, with every change approved by the office before it touches the church book.
7. **Later, if churches ask:** bus routes, hosted offering at scale, a mobile app. Not planned: plugins, translations, congregation maps.

**Decisions**

- **Pilot church:** Maranatha, currently on Servant Keeper. The Servant Keeper importer (members and giving history) is a phase 1 must-have.
- **Pricing:** self-hosting is free; hosting is paid.
- **Locations:** one church per install. Multiple locations and mission churches are not on the roadmap.
- **Giving phasing:** giving records ship in phase 1; giving entry and statements ship in phase 2.
- **Stack:** TypeScript end to end, chosen for the fewest moving parts in a self-hosted install.
  - SvelteKit (Node adapter) serves the app and the REST API from one container.
  - PostgreSQL 17 with Drizzle ORM and versioned migrations.
  - Better Auth with TOTP two-factor.
  - pg-boss for background jobs (backups, statement runs), so no Redis.
  - sharp for photo thumbnails; Typst for PDFs (statements, pictorial directory, letters of transfer).
  - Caddy as the optional reverse proxy for automatic TLS.

**Still open**

- [ ] Get a Servant Keeper export from Maranatha (members, families, giving) and note the Servant Keeper version.
- [ ] Hosted price (deferred).

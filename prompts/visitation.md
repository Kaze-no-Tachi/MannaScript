# Prompt: visitation records and visitor follow-up

Paste everything below the line into Claude Code at the root of this repository. Run it after `prompts/workflow-fixes.md` is finished (it builds on group 1, the one-step join form, and group 11, the Members and Visitors pages).

---

Build visitation records and visitor follow-up, as described in the "Visitors and visitation" section of `docs/PRD.md`. Same working rules as before: tests first, whole suite green (`scripts/test.sh`, type check included), `docs/PROGRESS.md` updated, a commit per milestone below, every judgment call in `docs/DECISIONS.md`, and no questions to me: decide, record it, keep going.

Visitation is central to an independent Baptist church: a visitor's path is first visit, visitation, saved, baptized, joined. The goal is that nobody who visits falls through the cracks, and that the soul-winning team can record a visit in under a minute, often from a phone.

## V1. Visit records

- New `visit` table: person (or household), date, who went (one or more users or people), outcome, note, next step, next step due date, assigned to (user), source (visitation night, phone call, church service, bus route, other), created by. Every change audited.
- Outcomes, in this wording: Visited, Not home, Left a card, Gospel presented, Saved, Invited to church, Prayed with, Phone call. More than one outcome per visit is allowed (for example Gospel presented and Saved).
- Recording **Saved** creates the salvation record in the same transaction: date of the visit, place "Visitation" (editable), led to the Lord by the selected person who went. If the person already has a salvation record, ask in the form whether this is a profession of assurance instead, and do not create a second salvation record.
- Visits show on the person's page as a timeline under the church book, newest first.
- Visitation notes are not locked: anyone who can see the person sees their visits. Only pastoral notes stay locked (unchanged).

## V2. Permissions and role

- New permission `visitation.log`: record and edit visits. Reading visits needs only `people.view`.
- Grant `visitation.log` to Pastor, Clerk and Administrator.
- New built-in role **Visitation team**: `people.view` and `visitation.log` only. No giving, no pastoral notes, no editing of membership or spiritual records except the salvation record created by a Saved visit.
- Add the new role and permission to the PRD matrix in `src/lib/permissions.ts` and to the permission matrix tests. Update the access table in `docs/PRD.md`.

## V3. The Visitors page, filled in

- Fill in the columns group 11 left room for: times visited, last contact (date and outcome), assigned to, next step and due date.
- Default sort: needs follow-up first (no contact yet, or next step overdue), then by first visit, newest first.
- Filters: assigned to me, not contacted, overdue, saved but not yet baptized, by source.
- Quick actions on each row: Record a visit, Assign, Join (opens the one-step join form).
- A "Record a visit" form that works well on a phone: person search, outcome checkboxes, who went (defaults to me), note, next step. Large touch targets.

## V4. Follow-up lists and the dashboard

- Dashboard cards, shown to anyone with `people.view`:
  - Visitors not contacted in 7 days (count, links to the filtered Visitors page).
  - Saved but not yet baptized (count and list).
  - My follow-ups due (for users with `visitation.log`).
- Make the 7 days a church setting.

## V5. Visitation night sheet

- A printable PDF (Typst, same fonts as the other PDFs) for a visitation team: each assigned person or household with name, address, phone, first visit, last contact and next step, and blank lines for notes. Grouped by assignee, optionally filtered to one team or one area (ZIP code).
- Entering the results afterward is fast: from the sheet's list, open each person straight into Record a visit.

## Tests that must exist and pass

- A Saved visit creates exactly one salvation record with the right date and soul winner, and none when one already exists.
- The Visitation team role can record visits and see people, cannot see giving or pastoral notes, and cannot edit membership events or other spiritual records (permission matrix covers every new route and page).
- Anyone with `people.view` reads visits; only `visitation.log` writes them; every write has one audit row.
- Visitors page order and filters (not contacted, overdue, assigned to me, saved not baptized) return the right people.
- Dashboard counts match the lists they link to.
- The visitation sheet PDF renders and contains only people assigned to the chosen team.
- Playwright: a Visitation team user records a visit as Saved on a phone-sized screen; the clerk then sees the person under "Saved but not yet baptized", records the baptism, and joins them by experience and baptism from the Visitors page; the person moves to Members with their visits kept.
- Demo seed: add visits for some visitors and attenders (fictional), including a few Saved and a few overdue follow-ups.

## Done means

V1 through V5 done and committed, suite and `scripts/smoke.sh` green, PRD and `docs/PROGRESS.md` updated, and a short summary to me: what the visitation team sees, what the clerk and pastor see, test counts, and any decisions I should look at.

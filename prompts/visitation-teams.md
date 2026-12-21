# Prompt: visitation teams of church members, phone-first visits, one-sided visit sheets

Read CLAUDE.md first. Run this after `prompts/demo-fixes.md`. Commit each part, keep the permission matrix and all tests green, and update docs/PROGRESS.md and docs/PRD.md (Visitors and visitation).

## Why

Most people who go out on visitation are church members, not MannaScript users. Today follow-up assignments can only go to users (`assignedTo` holds a user id), and the 4 × 6 visitor cards are hard to use:
- the front is mostly empty;
- the report and QR code are on the back, so they need double-sided printing that often misaligns;
- the print is small.

The new model: anyone in the church book can be on a visitation team, MannaScript users work from their phones, and everyone else gets a one-sided sheet or a short-lived personal link.

## Part 1: visitation workers are people, not users

1. **Workers.**
   - A person (member or attender) can be marked a **visitation worker**, with an optional phone and email for visitation messages that default to their person record.
   - If that person also has a MannaScript user account, link the two. Users with visitation.log are workers automatically.
2. **Teams.** Use Groups: add a group kind `visitation` (team). Members of a visitation team are the workers; a team leader is a group leader. Don't build a second team system.
3. **Assignment.**
   - Change follow-up assignment from a user to a **person** (`assigned_person_id`, referencing `person`), with a migration that maps existing user assignments to the user's linked person. If a user has no linked person, create the link or flag it in the migration report.
   - An assignment can go to one worker or to a team.
   - Everywhere that shows "assigned to" (Visitors page, follow-up lists, dashboard, menu badges) shows the person's name.
4. **Visit records.** "Who went" already accepts `{ personId, name }`. Make the picker search visitation workers (people), not users.
5. **Permissions.** Assigning needs visitation.log, as today. Being a worker gives no MannaScript access by itself; Part 3 gives non-users a narrow way in.

## Part 2: "My visits" on the phone (for users)

- A page `/visits/mine` built for a phone screen, listing the visits assigned to me or my teams, grouped by tonight, this week and overdue.
- Each stop shows:
  - name and household members;
  - address, with a "Directions" link (a `geo:` link on Android, Apple Maps on iOS, Google Maps elsewhere);
  - a tap-to-call phone number;
  - the reason for the visit, the last visit, and the public notes.
- **Never shown:** pastoral notes or giving. Salvation and baptism appear only to users with spiritual.view.
- **"Record visit"** opens the visit form for that stop with today's date and me (plus my teammates for the night) filled in as who went. Saving marks the assignment done, or sets the next step.
- Big tap targets, the restyled look, and it works in dark mode. Add it to the menu under Visitation, and make it the landing page for users whose only role is the Visitation team.

## Part 3: personal visit links for workers without an account

For a worker who isn't a MannaScript user, a visitation leader can send a **visit link** covering their assignments for a set time.

1. **The link.**
   - A random token (at least 32 bytes) at `/v/<token>`, stored hashed.
   - It covers one worker and their chosen assignments.
   - It expires at a time the leader picks: by default 11:59 pm on the visitation night, at most 7 days out.
   - The leader can revoke it at any time. No password, and nothing else in MannaScript is reachable from it.
2. **What it shows.** The same stop cards as Part 2, but stricter:
   - name, address and directions, phone, the reason for the visit, and the household members' first names;
   - **no** notes, spiritual status, giving, other people, or search.
3. **Reporting.**
   - The worker fills in the same visit form from the link.
   - Reports from a link land as **pending** in a "Visit reports to review" list for visitation leaders. A leader approves them, which writes the visit (and, for Saved, the salvation record, through the existing path), or edits or rejects them.
   - Nothing from a link changes church records until a user approves it.
4. **Sending.**
   - "Send visit link" shows the link and a QR code to copy or share from the leader's own phone.
   - If email is set up, it can also email the worker. SMS waits for the planned messaging work.
5. **Safety.**
   - Rate-limit `/v/`.
   - Every link creation, open (once per hour), report and revoke writes an audit row.
   - The pages send `noindex`, no-store and no-referrer headers.
   - Expired or revoked links show a plain "This link has expired. Ask your visitation leader for a new one."

## Part 4: replace the visitor cards with a one-sided visit sheet

1. **Remove** the 4 × 6 card and the double-sided layout (template, options, saved layout preference, tests).
2. **New printout: half-letter, two per letter page, one side only.** Cut once across the middle.
   - **Top half:** the church's small logo and name; the person's name large; household; address in big print with the phone; why they're being visited; the last visit. Use the same privacy rules as Part 2: no notes or giving, and spiritual status only for spiritual.view.
   - **Bottom half:** the visit report with the date, who went, outcome checkboxes matching the app, and note lines, plus a QR code.
   - **The QR code** opens that stop in "My visits" for users. Printed for a non-user worker, it opens their visit link (Part 3), if one exists.
   - Body text at least 12 pt, the name at least 20 pt.
3. **Print it from:** a person's page, the Visitors and follow-up lists (selected people), "My visits", and the visitation night sheet (one per stop, in route order). Each print writes one audit row listing who was printed, as today.

## Tests

- Migration from user assignments to person assignments.
- Permissions: workers without accounts can't reach any app page; the visit link shows only its assignments and is refused after expiry or revoke; token guessing is rate-limited.
- Link reports stay pending until approved, and approval writes the visit and, for Saved, the salvation record.
- "My visits" hides notes, giving and, without spiritual.view, spiritual status.
- Snapshot the PDF text of the half sheet for roles with and without spiritual.view.
- Playwright on a phone-sized viewport: record a visit from "My visits"; open a visit link, submit a report, approve it as the leader.
- Save screenshots in light and dark to `docs/screenshots/visitation/`.

## Note

Visit links and passkeys need HTTPS. Until the Maranatha instance is on its own domain with a certificate, test on the local stack.

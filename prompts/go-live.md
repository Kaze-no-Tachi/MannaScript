# Go live: remove the demo church, and a readiness checklist

Maranatha's instance was started with `SEED_DEMO=true`, and real records have already been added beside the demo ones (for example a person and household created on Dec 20). Before real data goes in, the office needs a safe way to remove exactly the demo data and a page that says whether the install is ready. No em dashes in any UI text.

## 1. Mark what the seed made

- Add a `demo` boolean (default false) to every table the seed writes: people, households, giving units, gifts, offerings and batches, deposits, funds created only for the demo, pledges, groups and classes and their members, attendance and Sunday school reports, service counts, visits and follow-ups, spiritual records, membership events, tags made only for the demo, saved lists and reports, letters and their logs, documents, prayer data if present, and the demo users (the `@example.org` logins).
- The seed sets `demo = true` on everything it creates from now on.
- **A migration marks the existing demo rows** on installs that were seeded: rows created by the seed's known fixtures (its fixed surnames and households, `example.org` emails, 555 phone numbers, its sample groups marked "(sample)", its demo users), and everything that hangs only off them (their gifts, visits, attendance, and so on). It writes a summary to the audit log. Anything a real user created or changed by hand after seeding is **not** marked, even if it's linked to a demo person: it's reported instead (below).

## 2. Remove demo data (Settings, Go live; `admin.settings`)

- **Dry run first, always:** a page listing what would be removed, by kind and count ("26 households, 61 people, 942 gifts, 3 users…"), and a separate list of **real records that touch demo ones** (a real visit to a demo person, a real person in a demo household, a letter a real user sent to a demo person, a demo person assigned as someone's visitation worker). Each conflict says what will happen: the real record is kept and unlinked, or the person must decide (move the real person to a new household, and so on). Nothing proceeds until every conflict has a choice.
- **Then remove:** a confirm step that requires typing the church's short name, takes a fresh backup first (and stops if the backup fails), then deletes the demo rows in one transaction in dependency order. Hard delete, not soft delete, since none of it is real. Stored files belonging to demo rows (photos, documents, kept letters) are deleted from storage after the transaction commits. Demo users are deleted; their sessions, tokens and passes go with them.
- The audit log keeps one entry with the counts and the backup's name; individual demo rows are not audited one by one.
- Afterward the page says "Demo data removed" with the date and offers nothing more. Running it again finds nothing.
- Statement runs, deposits and offerings that mixed demo and real gifts can't exist in practice, but if found they're listed as conflicts and nothing is removed until resolved.

## 3. The readiness checklist (same page, above the removal)

A list with a green check, an amber warning or a red stop for each, each linking to where it's fixed:

- Demo data: none present.
- `SEED_DEMO` is off (read from config; red if on, since a fresh empty database would load the demo again).
- Two-factor: the policy requires it for giving roles, and every giving user has it set up.
- Email: outgoing email configured, a test sent in the last 30 days, and SPF, DKIM and DMARC found for the sending domain.
- Backups: the last nightly backup succeeded within 26 hours, the off-site copy succeeded (amber if off-site isn't configured), and backups are encrypted.
- Storage: R2 configured for files (amber on local), and disk under 80%.
- HTTPS: `BASE_URL` is https and the certificate is valid for more than 14 days.
- Church details: name, address, phone, pastor's name, service times, and a logo for white paper.
- Users: every user linked to a real person, or marked as staff without one; no account placeholders left.
- Import: done, or marked "We're entering by hand".

A badge on Settings shows the count of red and amber items until all are green or dismissed by an administrator (dismissals audited).

## Checks

- Unit: the migration marks the seed's fixtures and nothing a real user created; conflict detection for each relationship type.
- Integration: on a seeded database with a few real records mixed in (a real person in a new household, a real visit to a demo visitor, a real letter), the dry run counts are right, conflicts are listed, removal keeps every real row intact, takes a backup first, deletes demo files, and running again removes nothing.
- Playwright: the checklist shows red for `SEED_DEMO`, the removal requires the short name, and the dashboard and lists are empty of demo names afterward.
- DECISIONS.md: "Demo rows carry a demo flag; Go live removes them after a dry run, conflict choices and a backup (December 2026)."

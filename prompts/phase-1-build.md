# Prompt: build and test MannaScript phase 1

Paste everything below the line into Claude Code, started at the root of this repository.

---

You are building **phase 1 of MannaScript**, a self-hostable church management system for independent Baptist churches. You will work alone, from an empty app to a tested, runnable Docker install, without asking me questions. When something is unclear, make the most reasonable decision, write it down in `docs/DECISIONS.md` (date, decision, why), and keep going.

## Read first, in this order

1. `CLAUDE.md`: standing rules for this repo.
2. `docs/PRD.md`: the product requirements. Phase 1 is defined in "Phases and decisions".
3. `docs/mockups/*.html` and `docs/mockups/screenshots/*.png`: the three screens (members list, member profile, giving unit). Match their layout, wording and hierarchy.
4. `brand/BRAND.md`, `brand/tokens.css`, `brand/tokens.json` and the SVGs: use these exact colors, fonts and logo files.

## Phase 1 scope (build all of it)

1. **Access control and audit log.** Built-in roles: Administrator, Pastor, Clerk, Treasurer, Counter, Superintendent, Teacher, Deacon (read-only), with the permission matrix in the PRD. Custom roles cloned from built-ins. Enforce every rule on the server (API and page loads), never only in the UI. Append-only audit log of every create, update and delete on people, households, relationships, membership events, spiritual records, giving units, envelope assignments, funds and contributions: user, timestamp, entity, before and after JSON. Also log sign-ins, failed sign-ins, exports and imports. No role can edit or delete audit rows.
2. **Auth.** Email and password (Argon2id), TOTP two-factor, required for any role with a giving permission. Admin-generated password reset link when SMTP is not configured. Session idle timeout per role (giving roles 30 minutes).
3. **People and households.** Person fields, statuses, households with address and roles (head, spouse, child, other), person-to-person relationships across households, moving a person between households with history kept. Custom fields (text, date, yes/no, choice).
4. **Photos.** Upload per person and per household, crop in the browser, thumbnails with sharp, stored on a volume, served only to signed-in users with directory access. No public URLs.
5. **Membership events (the church roll).** Received: by experience and baptism, by letter (from which church), by statement, restored. Dismissed: by letter (to which church), death, exclusion, at own request. Optional business meeting date. Church roll as of any date is computed from events, never stored as a flag.
6. **Spiritual records.** Salvation (date, place, who led them to the Lord, notes) for anyone including non-members. Baptism (date, church, by whom), with a flag for baptism elsewhere so the clerk sees who needs baptism here.
7. **Directory and lists.** Search, filters, saved lists, in-app directory with photos, birthdays and anniversaries list, annual clerk's report (received by each method, dismissed by each method, net change).
8. **PDFs with Typst.** Pictorial directory, letter of transfer, clerk's report. Libre Caslon Text for headings, per the brand. Bundle the fonts in the image.
9. **Giving records (no weekly entry screen yet).** Giving units (household or individual), envelope assignments with date ranges (the envelope ID in use on each gift date is preserved), funds with a deductible flag, contributions (date, unit, fund, amount, method, check number, batch reference, source). Giving unit page and fund reports as in the giving-unit mockup. Contributions arrive in phase 1 only through import. Giving data is invisible to roles without a giving permission, including in search, member profiles, exports and the directory.
10. **Import.** Generic CSV importer with a column mapper and a dry-run preview showing creates, updates and errors before anything is written. A Servant Keeper adapter for people, households and giving history, built as a mapping preset on top of the CSV importer. **I do not have a real Servant Keeper export yet.** Do not guess Servant Keeper's field names and present them as fact. Build the preset so its column mapping is a plain config file, ship a fixture you create yourself (clearly named `fixtures/servant-keeper-SAMPLE-not-real.csv`), and add an entry to `docs/OPEN-ITEMS.md` saying the preset must be checked against Maranatha's real export.
11. **Export and backups.** Full export (CSV per table plus photos) as a zip. Nightly backup job (pg_dump plus photos archive) to a backup volume, 30-day retention, optional S3-compatible target. Restore from the admin screen.
12. **Docker packaging.** One app image plus Postgres 17 in `docker-compose.yml`, named volumes for data, photos and backups, all config by environment variables (`.env.example` documented), migrations run on start, optional Caddy service for TLS. Target under 1 GB RAM at idle with a few hundred members.

Out of scope for phase 1: weekly giving batch entry, year-end statements, faith promise, Sunday school, mobile app, member self-service, multi-church hosting. Do not build them. Design the schema so they slot in later without rework.

## Stack (decided; do not substitute)

TypeScript everywhere. SvelteKit with adapter-node serving the app and a REST API (`/api/v1/...`) from one container. PostgreSQL 17, Drizzle ORM, versioned migrations. Better Auth with its TOTP plugin. pg-boss for background jobs (no Redis). sharp for thumbnails. Typst CLI for PDFs. Vitest for unit and integration tests, Playwright for end-to-end tests. pnpm.

## Data rules

- Never collect or store Social Security numbers, bank account numbers, routing numbers or card numbers. Check number only.
- Money is integer cents. Dates for events (salvation, baptism, received, gift date) are `date`, not timestamps.
- The person is the hub (see the data model in the PRD). Membership status shown in lists is derived from membership events.
- Soft-delete people and households; hard deletes are not exposed in the UI.

## How to work

1. Start by writing `docs/PLAN.md`: milestones in build order, each with its tests. Suggested order: scaffold and Docker, schema and migrations, auth and roles, audit log, people and households, membership and spiritual records, photos, directory and reports, giving records, import, PDFs, export and backups, polish against the mockups.
2. Work one milestone at a time. For each: write the tests, build it, run the whole test suite, fix until green, update `docs/PROGRESS.md` (what is done, what is next), then `git commit` with a clear message. Never leave the suite red at a commit.
3. Seed script with a fictional demo church (about 60 people, 25 households, a few years of membership events, one year of imported giving). Names and data must be obviously fake. Never use real people.
4. If you get stuck on the same problem for more than three attempts, write it in `docs/OPEN-ITEMS.md`, pick a workaround, and move on.

## Tests that must exist and pass

- **Permission matrix:** for every role and every API route and page, a test asserting allowed or denied, generated from one table that mirrors the PRD. Include: Clerk cannot read any giving data through any route, search or export; Counter cannot read history; Teacher sees only their own class (stub the class table now); Administrator does not see giving or pastoral notes by default.
- **Audit log:** every mutating route writes exactly one audit row with correct before and after; audit rows cannot be updated or deleted by any role.
- **Church roll:** the roll as of a date matches the events across join, dismiss and restore sequences.
- **Envelope history:** changing a unit's envelope ID does not change the number shown on earlier contributions or reports.
- **Import:** dry run writes nothing; real run matches the dry-run counts; re-running the same file creates no duplicates.
- **Backup and restore:** back up, wipe the database, restore, and compare row counts and a checksum of the people and contributions tables.
- **Two-factor:** a giving role cannot sign in without TOTP set up.
- **End to end (Playwright):** clerk adds a member with household and photo; clerk records received-by-letter and baptism; treasurer imports giving history and sees fund totals; clerk generates the pictorial directory PDF.
- **Docker smoke test:** a script (`scripts/smoke.sh`) that runs `docker compose up -d --build` on a clean volume, waits for health, signs in as the seeded admin, loads the members list, and shuts down. Run it at the end.

## UI

Follow the mockups and brand files: left sidebar with the church book logo and MannaScript wordmark, Inter for the UI, ink blue as the only action color, status chips in the brand's good, warn and neutral colors. Keyboard accessible, visible focus, labels on every input, text contrast at least 4.5:1. Large-type option in user settings. Works in a phone browser (no native app).

## Done means

- Every phase 1 item above works in the running Docker install.
- The full test suite and `scripts/smoke.sh` pass from a clean clone.
- `README.md` explains install, upgrade, backup, restore and import in plain language a church volunteer can follow.
- `docs/PROGRESS.md` shows every milestone complete, `docs/DECISIONS.md` lists every judgment call, `docs/OPEN-ITEMS.md` lists what still needs me (the real Servant Keeper export at minimum).

When you finish, give me a short summary: what works, test counts, anything in OPEN-ITEMS, and the exact commands to run it.

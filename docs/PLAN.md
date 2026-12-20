# Phase 1 build plan

Milestones in build order. Each milestone ends with the whole suite green, `docs/PROGRESS.md` updated and a commit.

How tests run: everything runs inside a Linux test container (`scripts/test.sh`) that has Node, pnpm, the Postgres 17 client tools, Typst, the bundled fonts and Chromium, next to a throwaway Postgres 17. That way the suite behaves the same on any machine with Docker, and backup, restore and PDF tests use the same binaries as the production image.

## M1. Scaffold and Docker

SvelteKit (adapter-node) + TypeScript + pnpm, brand tokens and fonts bundled, `Dockerfile` (app image with pg client 17, Typst, fonts), `docker-compose.yml` (app + Postgres 17 + optional Caddy profile), `.env.example`, health endpoint, test container.

Tests: unit smoke test runs; health endpoint returns 200 against the dev server.

## M2. Schema and migrations

Drizzle schema for auth tables, roles, audit log, people, households, household history, relationships, custom fields, membership events, spiritual records, pastoral notes, saved lists, Sunday school class stub, giving units, envelope assignments, funds, contributions, import runs, backups, settings. Versioned SQL migrations, run on server start. Audit log protected by a trigger that rejects UPDATE, DELETE and TRUNCATE.

Tests: migrations apply to an empty database; the audit trigger rejects update and delete.

## M3. Auth and roles

Better Auth (email and password with Argon2id, TOTP plugin). Built-in roles from the PRD matrix, custom roles cloned from built-ins, users with several roles. Giving roles must enroll in TOTP before anything else works. Per-role idle timeout. Admin-generated reset link (and email when SMTP is set). Sign-in, failed sign-in logged.

Tests: two-factor enforcement, idle timeout, reset link, permission derivation from the matrix.

## M4. Audit log

One `audit()` call inside each service transaction. Audit viewer filtered by permission (giving and pastoral audit rows hidden from roles without those permissions).

Tests: every mutating route writes exactly one audit row with correct before and after; no route or role can change audit rows.

## M5. People and households

Person fields, derived status, households with address and roles, relationships across households, move between households with history, custom fields, soft delete. Members list, profile, household pages.

Tests: CRUD, move keeps history, relationships show inverse labels, custom fields validate by type.

## M6. Membership and spiritual records

Received and dismissed events with the church book wording, business meeting date, church roll as of any date, salvation and baptism records, "Baptism not recorded" list (originally "needs baptism here"; see DECISIONS, December 2026), pastoral notes (Pastor only).

Tests: church roll across join, dismiss and restore sequences; event order validation.

## M7. Photos

Upload, crop in browser, sharp thumbnails with EXIF stripped, volume storage, served only through a permission-checked route.

Tests: unauthenticated and unauthorized requests get no photo; thumbnails generated.

## M8. Directory and reports

Search, filters, saved lists, in-app directory, birthdays and anniversaries, annual clerk's report.

Tests: clerk's report counts by method; saved lists reproduce filters.

## M9. Giving records

Giving units, envelope assignments with date ranges, funds with deductible flag, contributions, giving unit page and fund report. Giving invisible to roles without a giving permission everywhere.

Tests: envelope history; Clerk cannot read giving through any route, search or export; Counter cannot read history.

## M10. Import

Generic CSV importer with column mapper and dry-run preview. Servant Keeper preset as a plain JSON mapping file plus a self-made sample fixture.

Tests: dry run writes nothing; real run matches dry-run counts; re-run creates no duplicates.

## M11. PDFs

Typst templates for pictorial directory, letter of transfer, clerk's report, with bundled Libre Caslon Text.

Tests: each PDF renders (valid `%PDF` header, non-trivial size) and respects permissions.

## M12. Export and backups

Full export zip (CSV per table the user may read, plus photos). Nightly pg-boss backup job (pg_dump plus photo archive), 30-day retention, optional S3-compatible upload, restore from the admin screen.

Tests: back up, wipe, restore, compare row counts and checksums of people and contributions; export for Clerk has no giving files.

## M13. Permission matrix, end to end, polish

Route-by-role permission matrix test generated from one table. Playwright end-to-end flows. Polish against mockups, large-type setting, phone layout, accessibility pass. README for volunteers. `scripts/smoke.sh` against a clean Docker install.

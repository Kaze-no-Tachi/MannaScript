# Decisions

Judgment calls made while building phase 1. Newest last.

| Date | Decision | Why |
| --- | --- | --- |
| 2026-12-17 | Use SvelteKit 3 (current major), Svelte 5, Vite 8, TypeScript 7. | Current versions of the fixed stack; every other package supports them. Kept the `$lib` import alias through the `alias` option. |
| 2026-12-17 | Tests run inside a Linux container (`scripts/test.sh`) next to a throwaway Postgres 17. | Backup, restore and PDF tests need `pg_dump` 17 and Typst; the container matches production and needs only Docker on the host. |
| 2026-12-17 | Better Auth's HTTP handler is not mounted. Sign-in, two-factor and sign-out run through the app's form actions calling `auth.api`. | One code path for sign-in logging, throttling and the giving-role two-factor rule. A REST client sign-in endpoint can be added later for a PWA. |
| 2026-12-17 | Sign-in throttling is done by the app (10 failures per email, 50 per IP, in 15 minutes), counted from `sign_in_failed` audit rows. | Better Auth's rate limiter only covers its HTTP endpoints, which are not mounted. The audit log already records failures and survives restarts. Better Auth's own 2FA limits (5 tries per challenge, lockout) still apply. |
| 2026-12-17 | An unknown or disabled email runs a dummy Argon2 check before answering. | So response time does not reveal which emails have accounts. |
| 2026-12-17 | A giving-role user without TOTP gets a restricted session that can only reach the setup page and sign out. | "Cannot sign in without TOTP set up" while still letting them enroll without an admin's help. |
| 2026-12-17 | Two database roles: the owner runs migrations in a one-shot `migrate` service; the app connects as `APP_DB_USER`, which owns no tables, cannot alter or disable triggers, and has only SELECT and INSERT on `audit_log`. | The image's default Postgres user is a superuser that could switch off the append-only trigger. The app never receives the owner password in Docker. |
| 2026-12-17 | Audit history for users without `audit.view`: only one record at a time (entity and id), only types they can open, no IP addresses. Users, roles, sign-ins, settings, imports, exports and backups need `audit.view`. | History should not reveal more than the record itself. |
| 2026-12-17 | Contribution amounts may be negative. | Servant Keeper history may include refunds and corrections; rejecting them would make imported totals disagree with the old system. |
| 2026-12-17 | Membership status shown in lists is derived: on the roll (Member or Non-resident member), Former member, Deceased, or the stored non-member status (Attender, Visitor, Prospect). | The PRD makes the roll event-based; non-member statuses are not events. |
| 2026-12-17 | Backups are listed from the backup volume, not a database table. | A restore would otherwise rewind the database's own record of which backups exist. |

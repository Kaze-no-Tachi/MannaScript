# Progress

Plan: `docs/PLAN.md`. Tests run with `scripts/test.sh` (Docker only).

## Done

- **M1 Scaffold and Docker** (partial): SvelteKit 3 + adapter-node, brand tokens, bundled Inter and Libre Caslon Text, Dockerfile (Postgres 17 client, Typst 0.15.1), `docker-compose.yml` (migrate, app, Postgres 17, optional Caddy), test container, health endpoint. Production image build and `scripts/smoke.sh` not yet run.
- **M2 Schema and migrations**: full phase 1 schema, versioned migrations, audit log trigger. Migrations run as the database owner in a separate `migrate` step; the app uses its own role that owns no tables and holds only SELECT and INSERT on `audit_log`.
- **M3 Auth and roles** (server side): Argon2id passwords, TOTP via Better Auth, giving roles forced to set up TOTP before anything else, per-role idle timeout (30 minutes for giving roles), admin reset links, built-in roles from the PRD matrix, custom roles cloned from built-ins, sign-in throttling, equal-time answers for unknown emails, sign-in and failed sign-in logging.
- **Audit history visibility**: without the audit-log permission, users read only one record's history, for record types they can already open, without IP addresses.

Tests at this checkpoint: 6 unit, 23 integration, all passing. Type check not yet part of the gate.

## Next

- Type check (`pnpm check`) in the gate; production image build.
- M4 audit coverage on every mutating route, then M5 people and households.

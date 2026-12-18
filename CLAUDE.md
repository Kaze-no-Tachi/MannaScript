# MannaScript

Self-hostable church management software ("the church book") for independent Baptist churches. Pilot church: Maranatha, currently on Servant Keeper.

## Source of truth

- Requirements: `docs/PRD.md`
- Screens: `docs/mockups/` (HTML) and `docs/mockups/screenshots/` (PNG)
- Brand: `brand/` (logo SVGs, `tokens.css`, `tokens.json`, `BRAND.md`)
- Phase 1 build instructions: `prompts/phase-1-build.md`

## Standing rules

- Stack is fixed: TypeScript, SvelteKit (adapter-node), PostgreSQL 17, Drizzle, Better Auth with TOTP, pg-boss, sharp, Typst, Vitest, Playwright, pnpm, Docker Compose.
- Every permission is enforced on the server. A UI that hides a button is not access control.
- Giving data never reaches a user without a giving permission, by any route, search, export or report.
- The audit log is append-only.
- Never store SSNs, bank account or routing numbers, or card numbers.
- Money is integer cents; event dates are `date`.
- Church terminology comes from the Baptist church book: "received by experience and baptism", "by letter", "by statement", "restored"; "dismissed by letter", "death", "exclusion", "at own request". Do not modernize these labels.
- Seed and test data are fictional. Never use real people's names or details.
- Self-hosted installs make no outside network calls at runtime (bundle fonts; no telemetry unless the church opts in).
- Record judgment calls in `docs/DECISIONS.md` and blockers in `docs/OPEN-ITEMS.md`.

# Prompt: test port to all-Cloudflare (one Durable Object per church)

Read CLAUDE.md first. This is a **time-boxed experiment** to measure what a full move to Cloudflare would cost. It is not a migration. Nothing here gets merged into `main`.

## Where to work

Another Claude Code session is working on `main` (the UI restyle and the queue after it), so don't touch the main working folder. Create a separate worktree:

```
git worktree add ../mannascript-cf-spike -b spike/cloudflare
```

Work only in `../mannascript-cf-spike` and commit only to `spike/cloudflare`. Never merge, rebase onto `main` or push.

- Use demo seed data only, never real church data.
- If `wrangler` is already logged in, you may deploy to a throwaway Worker named `mannascript-spike` on a `workers.dev` address, protected so only signed-in users see anything. Otherwise run everything locally with `wrangler dev` and say so in the report.
- Don't create paid resources beyond what the Workers paid plan includes. If a step needs a paid product that isn't enabled (for example Containers), stop and report that, rather than signing up for anything.

## Time box

Stop after the equivalent of about two working sessions, or sooner if a blocker would sink the whole idea. A clear "no, because X" is a good result.

## The design to test

- **One Durable Object per church**, named by the church's slug, using the Durable Object's built-in SQLite storage. The church is resolved from the hostname, `maranatha.<domain>`. For local work, use a header or a fixed slug.
- **A thin Worker:**
  - SvelteKit runs with `adapter-cloudflare`.
  - Pages and API routes don't run SQL. They call methods on the church's Durable Object over RPC, passing the session token, so all business logic and every write run inside the Durable Object.
  - That gives each church one place that holds its data and can run real transactions (`ctx.storage.transactionSync`).
- **Drizzle with the SQLite schema** (`drizzle-orm/sqlite-core`) and its Durable Object driver. Migrations run inside the Durable Object when it starts, using Drizzle's migration support for Durable Objects.
- **Sign-in:** Better Auth runs inside the Durable Object against that church's SQLite, so users and sessions belong to the church. Password hashing must work within Workers' CPU limits; measure it (see Measure).
- **Background work:** Durable Object alarms for jobs that belong to one church; Queues only if something truly crosses churches.
- **Files:** photos and PDFs go to R2. Photo resizing uses the Cloudflare Images binding if it's available on the account; otherwise note it and use a WASM resizer for the experiment.
- **PDFs:** a Cloudflare Container (`@cloudflare/containers`) running the same Typst version and the same fonts as the current Docker image. The Worker sends the template name and JSON data, and gets the PDF back.

## The slice to port

1. The schema for: users and sessions (the Better Auth tables), roles and permissions, people, households, relationships, the audit log, and the `setting` table. Convert `uuid`, `jsonb`, `date` and check constraints to SQLite equivalents. Write down every conversion and anything that lost meaning.
2. The audit log stays append-only. SQLite has no separate database users, so add triggers that block UPDATE and DELETE on `audit_log` (`RAISE(ABORT, ...)`), and add a test proving the app's own code path can't change audit rows. Describe in the report how this protection is weaker than the current Postgres role setup, and whether anything closes the gap.
3. These services, ported with their logic unchanged and only the data access swapped: sign-in (including throttling based on audit rows and the dummy hash for unknown emails), people list and detail, add person, households, and the audit history view with its restricted access.
4. **One PDF:** the giving statement template for one demo giver, rendered through the Container. Store it in R2 and compare it byte-for-byte with what the current Docker stack makes for the same data, with the same fixed creation timestamp. If it doesn't match, find out why (fonts, Typst version).
5. **The tests:**
   - Port the integration tests for this slice: `auth.test.ts`, `audit.test.ts`, `add-person.test.ts`, the people and household tests, and the part of the permission matrix for these routes.
   - Run them with `@cloudflare/vitest-pool-workers` against real Durable Objects locally.
   - Keep the test cases themselves the same; change only setup and helpers. Every case you had to change or drop goes in the report with the reason.

## Measure

Record each of these in the report, with how you measured it:

- **Speed:**
  - Request time for the people list (300 seeded people) and for a person page, warm and cold, locally and deployed if you deployed.
  - Time to first request when the Durable Object starts and runs its migrations.
- **Password hashing:** CPU time of one hash and one verify inside a Worker or Durable Object, with the algorithm and settings used. Is Argon2id at the current settings possible, or do we need scrypt or weaker settings? Compare to OWASP's current guidance (look it up; don't quote from memory).
- **PDFs:** time for the statement through the Container (cold start and warm), and whether it matches the current output byte for byte.
- **Bundle size:** Worker size and Durable Object size against Cloudflare's current limits.
- **Effort:** lines changed per area (schema, services, tests, infrastructure). Then a per-module estimate for porting the rest of the app (giving and batches, statements, faith promise, visitation, Sunday school, import, backup and export, reports), rated small, medium or large, with the main risk for each.
- **Cost:** current Cloudflare prices (look up the published pricing pages; date-stamp them) for 1, 50 and 500 churches of Maranatha's size, about 300 people and 5,000 gifts a year. Count Workers, Durable Objects (requests, duration, SQLite storage), R2, Containers and Images. List your usage assumptions.
- **Backups and moving out:** how point-in-time recovery for Durable Objects works for us, how to export one church to a file nightly to R2, and how a church could leave with its data (SQLite file, CSV, or import into the Postgres self-hosted version).
- **Self-hosting:** if we go all Cloudflare, what does a church running its own server get? Check whether `workerd` in Docker can run the same Worker and Durable Objects with local storage, and what's missing (Containers, Images, R2 stand-ins). Give a yes, no or partial with the evidence.

## Report

Write `docs/spike/cloudflare-report.md` on the spike branch, covering:

- what was built;
- every measurement above;
- what broke or lost meaning (the audit guarantee, transactions, date handling, search with case and accents);
- a per-module estimate for the full port;
- the cost table;
- the self-hosting answer;
- a recommendation: go, go with changes, or stop. Say what would change your mind.

Keep it plain: someone deciding whether to spend the next two months on this should be able to read it in ten minutes. Commit the report and the spike code to `spike/cloudflare`, then tell me the branch and folder.

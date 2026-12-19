# Spike: MannaScript on Cloudflare (one Durable Object per church)

Branch `spike/cloudflare`, folder `../mannascript-cf-spike`, code in `cf/`. Run on December 18, 2026. Not for merge.

## The answer in one paragraph

It works. The slice runs on Cloudflare with one Durable Object per church, 87 ported test cases pass against real Durable Objects, Argon2id at OWASP settings fits comfortably, the giving statement from the Container is byte-for-byte identical to today's Docker output, and hosting 500 churches would cost about $35 a month. **But I recommend we stop here for now, and not spend the next two months on it.** The reasons are not speed or cost. They are the size of the rewrite (every transaction and most raw SQL change, not just the driver), a weaker audit-log guarantee, a self-hosting story that would split the product in two, and a toolchain that changed under me several times in one day. Section 9 says what would change my mind.

## 1. What was built

- **Church Worker** (`cf/church`): `ChurchDO`, a SQLite-backed Durable Object named by the church slug. On start it runs Drizzle migrations, then creates the built-in roles and settings. Better Auth runs inside it against the church's own SQLite. All business logic and every write happen here. It also holds `PdfContainer` (Typst in a Cloudflare Container).
- **SvelteKit Worker** (`cf/src`, `@sveltejs/adapter-cloudflare` 10): no SQL. Each request makes one RPC call `call(cookie, ip, op, args)` to the church's Durable Object and gets `{status, body, setCookie}` back. The church comes from the host name (`maranatha.<domain>`), with an `X-Church` header or `DEFAULT_CHURCH` where there is no per-church host.
- **Ported services** (logic unchanged, data access swapped): sign-in (audit-row throttling, dummy hash for unknown emails, per-role idle timeout), people list and detail, add person (with photo, all-or-nothing), join, move, relationships, households, custom fields, roles, church and security settings, and audit history with its restricted access. Ported as small supporting pieces: the membership-event timeline rule and a minimal user create.
- **Files:** photos go to R2 under `<slug>/photos/` and are resized by the **Cloudflare Images binding**, which works on this account. Statement PDFs go to R2 under `<slug>/statements/`.
- **Deployed:** `https://mannascript-spike.jeremy-8f8.workers.dev` plus `mannascript-spike-church`, R2 bucket `mannascript-spike-files`, and the Container image. Everything except `/sign-in` and `/api/health` needs a signed-in user. `/__spike/*` (provisioning, seed, benchmarks) answers 404 without a secret token. The data is fictional demo data only.
- **Self-host test:** the same two built Workers ran under plain open-source `workerd` on this laptop, each church a `.sqlite` file on disk (section 7).

## 2. What broke or lost meaning

### Transactions (the biggest finding)

Drizzle's Durable Object driver runs `db.transaction(cb)` as `ctx.storage.transactionSync(() => cb(tx))`. **If `cb` is async, which every current MannaScript service is, nothing rolls back.** The test `do-basics.test.ts` proves it twice: a failure after an `await` left its rows behind, and so did a failure *before* any `await` (the async function turns the throw into a rejected Promise, so `transactionSync` sees a normal return and commits). There is no error and no warning.

- **Fix used:** every transaction body became synchronous (`.get()`, `.all()`, `.run()`, `audit()` made synchronous). Anything awaited moves outside: password hashing (`createUser` hashed inside its transaction), R2 writes, image resizing, the Container.
- **The alternative** `ctx.storage.transaction(async ...)` does roll back across awaits. But I measured that it **holds every other request for that church** until it finishes (a concurrent write waited 497 ms for a 494 ms transaction). A slow R2 or Container call inside one would freeze the whole church. Synchronous transactions are the right model.
- **Cost:** 57 `db.transaction(async ...)` bodies in the current services have to be rewritten this way, and a review must make sure no new one ever slips in. TypeScript does not catch it.

### The audit log guarantee is weaker

| | Postgres today | SQLite in a Durable Object |
|---|---|---|
| UPDATE/DELETE from the app | Trigger refuses | Triggers (`RAISE(ABORT)`) refuse. Tested from Drizzle, raw SQL and inside a transaction, which rolls back whole. |
| App code drops the guard | Impossible: the app role has no owner rights and `UPDATE, DELETE, TRUNCATE, TRIGGER` are revoked | **Possible.** The same code that writes can `DROP TRIGGER audit_log_no_delete; DELETE FROM audit_log`. The test does exactly that and leaves 0 rows. |
| Wipe everything | Needs owner credentials | `ctx.storage.deleteAll()` from any code in the object |
| Roll back history | Needs a restore | PITR can restore the object to any point in the last 30 days (by design) |

SQLite has no users or GRANT, and workerd exposes no SQL authorizer, so nothing inside the database closes this. What would make tampering *detectable*, though not impossible: a hash chain (each audit row stores a hash of the previous row plus its own content), with the chain head written nightly to an R2 bucket under a bucket lock (retention lock), and a check that refuses to start if the chain does not verify. That is real work and still weaker than today. Anyone with Cloudflare account access can do anything; that is equally true of the Postgres server's root user.

### Data type conversions (schema)

| Postgres | SQLite | What changed |
|---|---|---|
| `uuid` with `defaultRandom()` | `text`, `crypto.randomUUID()` in the app | Ids are no longer made by the database. Raw SQL inserts must supply them (one test helper changed). |
| `timestamptz` | integer milliseconds (Drizzle `timestamp_ms`) | No zone stored. `now() - interval` becomes millisecond arithmetic. |
| `date` | `text` with `CHECK (date(x) IS x)` | Still refuses `2026-02-30` and `12/25/2020` (tested). SQLite has no date type: comparisons are text comparisons, which work for `YYYY-MM-DD` only. |
| `boolean` | integer 0/1 | Raw SQL that returned `true` now returns `1` (for example `r.person_id = ?` as `mine`). |
| `jsonb` | text holding JSON | `->>` returns `1`/`0` for JSON booleans where Postgres returned `'true'`/`'false'`. The custom-field filter needed a `json_type` case to keep its meaning. There are no jsonb operators or GIN indexes. |
| `text[]` (permissions, choices, visit outcomes) | JSON array in text | Fine through Drizzle. Raw `= any(...)` SQL would need `json_each`. |
| `bigserial` / `bigint` | integer autoincrement / integer | Nothing lost (64-bit). |
| `check()`, partial unique indexes, foreign keys | same | All work. `PRAGMA foreign_keys` is on in Durable Objects (tested). |

### SQL that had to be rewritten

- **`LATERAL` joins** became correlated subqueries (four per person in the people list).
- **`json_agg`/`json_build_object`** became `json_group_array(json_object(...) ORDER BY ...)`, parsed in JS.
- **`regexp_replace`** does not exist. Phone search now strips only `space ( ) - . + /`, where Postgres removed every non-digit.
- **`ILIKE`** became `LIKE`. That is case-insensitive for **ASCII only**: "Émile" does not match "émile". Neither version ignores accents (the old migration comment says "accent-insensitive", but the code never did that). An accent and case fold column would fix both.
- **`extract`, `make_interval`, `::int`** became `strftime`, `date(?, '-N years')` and plain `count(*)`.
- **`sqlite_version()` is not an authorized function** in Durable Object SQL, so a few SQLite functions are simply unavailable.

### Dates and time zones

In Workers, **JS local time is UTC and SQLite `date('now')` is UTC**, so after 6 or 7 pm in Indiana "today" becomes tomorrow: new visitors get tomorrow's first-visit date, and the status-as-of-today query flips early. I replaced `today()` with an explicit church time zone (`Intl.DateTimeFormat`, `America/Chicago` by default) and pass it into SQL. Every `current_date` and `now()` in the rest of the app needs the same treatment.

**The current app already has half of this bug.** Checked on the dev stack after this report was first written: the app container runs on `America/Chicago`, so JS `today()` is right, but the Postgres session time zone is `Etc/UTC`, so SQL `current_date` and `now()` (28 uses) already roll over at 6 or 7 pm Central. Added to `docs/OPEN-ITEMS.md` on `main`. Likewise, Postgres `ILIKE` on the dev database does fold case for accented letters, so the "Émile" case problem is new in SQLite; accent folding is missing in both.

### Other things that changed meaning or needed care

- **Module-level state leaks between churches.** Durable Objects of one class can share an isolate, so the current singletons (`db`, the Better Auth instance, the two-factor policy cache) would be shared across churches. `db` now resolves the current church through AsyncLocalStorage per RPC call, and the caches live in a per-church memo. Any module-level cache in the rest of the app is a cross-church data-leak risk and must be audited.
- **Errors across RPC:** SvelteKit's `error(403)` thrown in the Durable Object does not survive RPC, so the DO converts HttpError and ZodError into `{status, body}` itself.
- **Files over RPC:** a `File` cannot cross RPC. Uploads cross as an `ArrayBuffer`.
- **Photos:** Images uses `gravity: auto` rather than sharp's `attention` crop and has no mozjpeg, so the bytes differ. It keeps a 32-byte copyright EXIF block and **strips GPS** (tested on the deployed spike: in 1600×1200, out 800×800 and 160×160).
- **Emails:** SQLite `lower()` folds ASCII only. Harmless for normal email addresses.

## 3. Measurements

Local means `wrangler dev` on this laptop. Deployed means the `workers.dev` address, measured from Evansville over the internet, where the round trip for `/api/health` (which never touches a Durable Object) was 28 to 113 ms. Timings come from the client (`bench.mjs`: 20 warm requests per row, median, with 90th percentile in brackets). Workers freeze `Date.now()` during CPU work, so **CPU time comes from Cloudflare's own tail logs** (`cpuTime` per invocation), not from timers in the code.

### Speed (300 seeded people)

| Request | Local first | Local warm | Deployed first after idle | Deployed warm |
|---|---|---|---|---|
| `GET /api/v1/people` (300 rows, 155 KB JSON) | 18.6 ms | 16.8 to 22.9 ms | 94 ms | 67 ms (79) |
| `GET /members` page | 32.6 ms | 24 to 37 ms | 120 ms | 101 ms (149) |
| `GET /api/v1/people/[id]` | 20.4 ms | 14.5 to 16.6 ms | 57 ms | 53 ms (56) |
| `GET /members/[id]` page | 25.2 ms | 20.7 to 21 ms | 69 ms | 72 ms (76) |
| `GET /api/health` (no Durable Object) | 8.5 ms | 9 to 12 ms | 27 ms | 30 ms (74) |

- **Cold Durable Object:** the first request to an idle church (a sign-in, which includes an Argon2id verify) took 310 ms deployed and 134 ms locally right after a restart. The reads after it were back at warm speed immediately.
- **New church, first request including all migrations, built-in roles and settings:** 27 to 40 ms locally; 430 to 520 ms deployed (about 350 ms over the network baseline).
- **Self-hosted workerd** (section 7), same laptop: people list 13 ms, person page 10.5 ms warm.
- The pages are plain server-rendered tables, not the real styled member pages, which pull in giving, visits and notes. SSR of the real components runs in the Worker and would add a little. The Durable Object side is what was measured.
- For comparison, the Durable Object lives near where it was first created (here, near Evansville). A church far from its object pays the distance on every request.

### Password hashing

| Algorithm (settings) | Where | Hash + verify, CPU | Notes |
|---|---|---|---|
| **Argon2id** m=19456, t=2, p=1 (WASM, openpgpjs `argon2id`) | deployed DO | **76 to 81 ms warm** (121 ms first, with WASM instantiation), about **40 ms per operation** | Fits easily under the 30 s default CPU limit. Locally about 31 ms per operation. |
| scrypt N=2^17, r=8, p=1 (`@noble/hashes`, pure JS) | deployed DO | 1,107 to 1,350 ms | Works but slow, and needs 128 MiB, the whole isolate memory limit. Not usable. |
| PBKDF2-HMAC-SHA256, 600,000 iterations (WebCrypto) | deployed | **fails**: `Pbkdf2 failed: iteration counts above 100000 are not supported (requested 600000)` | Works locally (about 440 ms), so **local and production differ**. The cap is not in Cloudflare's docs. |

- **Conclusion: Argon2id at the current settings works**, with the same PHC hash format as `@node-rs/argon2`, so hashes made by the Postgres version verify unchanged. That matters for migrating existing users. The `auth.test.ts` case "stores Argon2id password hashes" passes.
- **OWASP guidance** (Password Storage Cheat Sheet, fetched December 18, 2026; the page shows no revision date): Argon2id minimum m=19 MiB, t=2, p=1, with equal-strength trade-offs down to m=7 MiB, t=5. scrypt N=2^17, r=8, p=1 only "when the former is not available". PBKDF2-HMAC-SHA256 at 600,000 iterations. On Cloudflare only Argon2id meets its guidance in practice.
- **Memory risk:** the WASM module reserves 65 MB up front, out of 128 MB per isolate, and several churches' objects can share one isolate. One Argon2 instance per isolate is cached, which keeps this bounded, but a heavy page plus a sign-in in the same isolate could hit the memory limit. Watch it before a full port.

### PDFs (the giving statement, one fictional giver)

- **Byte for byte: identical.** The Container's PDF has SHA-256 `217987318be5ee04709b6d86e6ecb6ecedd4084e348843e10397cab6fa8b8970` (51,309 bytes), the same as `typst compile` inside the current `mannascript:local` image, with creation timestamp 1768910400. The fonts and templates hash identically too. The Container uses the same Typst 0.15.1 musl build and the repository's own fonts and templates. Nothing needed fixing.
- **Speed:**
  - Current Docker image: 30 ms of Typst.
  - Container, first call after deploy (container start): 1.8 s round trip.
  - Warm: in one run 136 to 157 ms round trip (Typst 54 to 74 ms). In two later runs, on `lite` and then `basic` instances, **700 to 1,040 ms** round trip (Typst 655 to 952 ms) for the same document. The CPU share Cloudflare gave the container varied by more than ten times. A year-end run of 150 statements in one PDF is fine either way. A treasurer reprinting one statement may wait a second.
- **Image:** 435 MB (`node:24-bookworm-slim` plus Typst). A static-binary image could be under 50 MB.
- Wrangler warned that this Container config uses **deprecated legacy scheduling**; the replacement `durable_object` scheduling policy is in public beta.

### Bundle size

| Worker | Uncompressed | Gzip | Startup (wrangler) | Limit (Workers Paid, docs as of Dec 17, 2026) |
|---|---|---|---|---|
| Church (Durable Object, Better Auth, Drizzle, zod, Argon2 WASM) | 2,963 KiB | 519 KiB | 131 ms | 64 MiB uncompressed (there is no longer a compressed limit); 1 s startup |
| SvelteKit app | 457 KiB | 109 KiB | 13 ms | same |

There is plenty of room: a full port might reach 6 to 8 MiB.

## 4. Effort

### Lines changed in the spike

| Area | Change |
|---|---|
| **Schema** | 722-line Postgres schema → 454-line SQLite schema for the slice's tables (git diff: +130 / -398, the deletions mostly being unported tables), plus an 18-line trigger migration. |
| **Services** | The 11 copied files: +379 / -298 (people.ts +85/-71, addPerson +44/-38, auth +33/-24, password +88/-5, signin +35/-13). Rewritten or cut down: audit +21/-21, photos +62/-37, users +38/-212 (only create), churchbook 71 of 218 lines. Logic is unchanged throughout; the changes are data access, synchronous transactions, time zone and church context. |
| **Tests** | The five test files: +84 / -59 (people.test.ts: no change at all). Helpers: +81 / -21, and global setup becomes per-file setup (+52 / -85). New: `do-basics.test.ts`, 178 lines. |
| **Infrastructure** (all new) | 820 lines (Durable Object class, Worker entry, church context, Container and server, wrangler and Cloudflare configs, test config, seed). Plus 132 lines of thin API routes and 148 lines of pages. |

### Test cases: 87 passed, 19 skipped (`pnpm build:all && pnpm test` in `cf/`)

Tests run in workerd through `@cloudflare/vitest-plugin`. Each file gets its own fresh church, provisioned on first use in place of the Postgres global setup. The integration tests call the built SvelteKit Worker over HTTP exactly as before, and read SQLite through a test-only RPC method (`testSql`, refused unless `TEST_HOOKS=1`).

| File | Result | Changed or dropped, and why |
|---|---|---|
| people.test.ts | 10/10 | Nothing changed. |
| add-person.test.ts | 9/9 | Generated images use a fixed JPEG (sharp is a Node addon and can't run in workerd). The photo-folder file count became an R2 object count. **Two `/api/v1/roll` assertions removed** (roll is not ported). The rollback case now fails at the `household_history` date CHECK instead of the event insert; everything still rolls back, photo included. |
| auth.test.ts | 14 passed, 6 skipped | **Skipped:** the 4 two-factor cases (the setup, challenge and settings pages are not ported, and one calls `/api/v1/giving-units`), and the 2 reset-link cases (not ported). Giving-role users are no longer enrolled in TOTP during setup. The idle-timeout helper's SQL changed from `now() - interval` to milliseconds. |
| audit.test.ts | 3 passed, 9 skipped | Kept: households (with photos), people/join/move/photos/family links, and "cannot be changed through the API". **Skipped:** 7 scenarios for unported areas, and "a scenario for every mutating route", which walks `src/routes` with `node:fs` and cannot run inside workerd. It would need a separate plain-Node test. |
| permissions.test.ts | 42 passed, 4 skipped | Runs the unchanged table for the 36 ported routes and 5 ported pages, across all 9 roles. Fixtures for unported areas are not made. **Skipped:** the Giving panel, old-address redirects, and the two coverage checks (`node:fs`). |
| do-basics.test.ts (new) | 9/9 | Transaction rollback behavior, concurrency, foreign keys, date CHECK, audit triggers, DROP TRIGGER gap. |

### Toolchain friction (each cost real time)

- **Two Workers are needed.** `adapter-cloudflare` 10 generates a Worker that only exports `fetch`, so the Durable Object lives in a second Worker bound by script name.
- **`event.platform` is unset** with this adapter; bindings come from `cloudflare:workers`.
- **`wrangler deploy` refuses** while the adapter's `.cloudflare/output` exists and points to the new `cf` CLI. Its banner says installing `cf` needs your approval, so I deployed a plain copy of the bundle with wrangler instead (`pnpm deploy:app`).
- **`@cloudflare/vitest-pool-workers` is deprecated** (it needed Vitest 4); its replacement `@cloudflare/vitest-plugin` supports Vitest 5. An auxiliary Worker cannot bind a Durable Object in the main test Worker (the pool renames it), so the integration project runs the built app as main and the church bundle as auxiliary.
- **Production differences:** the PBKDF2 cap exists only in production. A fresh cross-Worker binding answered `error code: 1042` for about two minutes after the first deploy.

### Estimate for porting the rest

Sizes are server lines today. The pattern for each: synchronous transactions, rewritten raw SQL, church time zone, no module state, tests ported as above.

| Module | Size | Rating | Main risk |
|---|---|---|---|
| Giving and batches (`giving`, `gifts`, `batches`, `givingPanel`) | 1,040 | **Large** | 20 async transactions, most raw SQL of any area (7 Postgres-only constructs in giving). Batch sign-off verifies a second counter's password and TOTP, which must happen before its transaction. Money totals must stay exact. |
| Statements | 475 | Medium | 11 Postgres-only constructs. Emailing runs as a long background job: it needs an alarm loop with progress saved between steps, because a Durable Object request has a 30 s default CPU limit. The PDF itself is proven. |
| Faith promise | 106 | Small | Little SQL. |
| Visitation | 464 | Medium | Date-heavy (overdue, next step due), so it is exposed to the UTC "today" problem. 5 transactions. |
| Sunday school | stub today | Small now | Only the teacher scope exists. |
| Import | 593 | **Large** | One transaction with per-row savepoints, including the dry run. A big Servant Keeper history in one synchronous transaction could exceed CPU limits and blocks the church while it runs. Splitting it into chunks loses all-or-nothing. CSV parsing must work without Node streams. |
| Backup and export | 334 | **Large** | `pg_dump` and `tar` go away. Replace with PITR, `cf durable-objects export`, and a nightly in-Worker dump to R2. There is no in-Worker SQLite dump API, so it would be a hand-written table-by-table export. Restore is new code. |
| Reports | 255 | Medium | Aggregates and date ranges; correctness tests on totals matter. |
| Church book (events, spiritual records, pastoral notes) | 218 | Small to medium | Timeline rule already ported. |
| Users, 2FA pages, reset links, email | 340 | Medium | Better Auth's two-factor flow across RPC with its cookies; SMTP from Workers needs TCP sockets or an email API. |
| Jobs (pg-boss) | 26 | Small | Durable Object alarms per church. |
| Real UI pages | most of `src/routes` | Medium | Each `+page.server.ts` becomes RPC calls. The Svelte components themselves move unchanged. |

**Rough total: 7 to 10 weeks for one developer**, before the audit hash chain, backup/restore and a self-hosting decision.

## 5. Cost

Prices fetched December 18, 2026 from developers.cloudflare.com pricing pages (Workers and Durable Objects modified Dec 8 and 11, R2 Dec 15, Containers Dec 7, Images Dec 8).

| Service | Included in Workers Paid ($5/month) | Overage |
|---|---|---|
| Workers | 10M requests, 30M CPU ms | $0.30 per M requests, $0.02 per M CPU ms |
| Durable Objects | 1M requests (each RPC call is one), 400,000 GB-s duration (billed at 128 MB, wall-clock) | $0.15 per M requests, $12.50 per M GB-s |
| DO SQLite | 25B rows read, 50M rows written, 5 GB-month | $0.001 per M read, $1.00 per M written, $0.20 per GB-month |
| R2 | 10 GB-month, 1M Class A, 10M Class B, no egress fees | $0.0185 per GB-month for new accounts from Jan 1, 2027 ($0.015 until then), $4.50 per M Class A, $0.36 per M Class B |
| Containers | 25 GiB-hours memory, 375 vCPU-minutes, 200 GB-hours disk | $0.0000025 per GiB-s, $0.00002 per vCPU-s, billed per 10 ms while running (including the idle time before `sleepAfter`) |
| Images | 5,000 unique transformations a month | $0.50 per 1,000. The docs conflict on whether the binding needs an Images Paid subscription; it worked on this account. |

**Assumptions per church (Maranatha's size):** 300 people, 5,000 gifts a year, 10 years of history.
- About 10,000 Worker requests a month, each making two Durable Object calls (20,000).
- 1 s of active Durable Object time per call (generous).
- 2,000 SQLite rows read per request (the people list reads about 5,000).
- 50,000 rows written a month.
- 100 MB of SQLite.
- 50 MB of photos plus nightly compressed backups, 20 MB × 30 kept.
- About 500 PDF renders a year at about 40 s of `basic` container time each (start, render, then `sleepAfter` cut to 30 s).
- About 50 new photos a year (2 transformations each).

| | 1 church | 50 churches | 500 churches |
|---|---|---|---|
| Workers | included | included | included (5M requests) |
| Durable Object requests | included | included (1M) | $1.35 |
| Durable Object duration | included | included (125k GB-s) | $10.60 |
| SQLite rows | included | included | included (20B read, 25M written) |
| SQLite storage | included | included (5 GB) | $9.00 (50 GB) |
| R2 | free tier | $0.15 (18 GB) | $6.50 (350 GB) |
| Containers | included | included | about $2 (about $15 in a January statement peak) |
| Images | included | included | included (plus a one-time onboarding of about $0.50 per 1,000 photos) |
| **Plan minimum** | $5.00 | $5.00 | $5.00 |
| **Total a month** | **about $5** | **about $5** | **about $35 (about $50 in January)** |

DO SQLite storage billing was announced for January 2026, but the pricing pages still use future tense, so I included it. Cost is not a reason to hesitate.

## 6. Backups and moving out

- **Point-in-time recovery** is built in: any Durable Object can be restored to any moment in the last 30 days, with `getBookmarkForTime()` then `onNextSessionRestoreBookmark()` and a restart. The restore itself returns a bookmark, so it can be undone. It covers one church at a time. The docs give no granularity, and it does not work in local development. It replaces our nightly `pg_dump` for "undo last Tuesday", but not for "the church wants a copy".
- **Nightly export to R2:** there is no in-Worker dump API. The two choices are:
  - a Durable Object alarm that reads each table and writes compressed JSON or CSV to R2 (`<slug>/backups/`); or
  - the new `cf durable-objects export --worker ... --class ... --name <slug>`, which downloads the object's database as one `.sqlite` file without waking it. That runs outside the Worker (for example a scheduled job in CI) and uses the `cf` CLI, not wrangler.

  I did not run the export, because `cf` needs your approval.
- **A church leaving:** the strongest point of this design. Each church's data *is* a standard SQLite file. Under workerd I opened one with stock Python `sqlite3`: integrity check ok, all tables, 300 people, and the audit triggers came along and still refused a DELETE. So a church can leave with:
  1. the `.sqlite` file itself;
  2. CSV per table (trivial from that file); or
  3. an import into the Postgres self-hosted version, which needs a converter for the type changes in section 2 (ids, ms timestamps, 0/1, JSON text). That is about a week of work, and is needed anyway if both versions exist.

## 7. Self-hosting: **partial**

**Evidence:**
- I ran the two built Workers, unchanged, under the open-source `workerd` binary (2026-12-16) with `durableObjectStorage = (localDisk = ...)`. Sign-in, seeding 300 people, the people list and the person page all worked, and storage was one `.sqlite` file per church.
- Cloudflare now promotes this: the workerd README says "Use it to self-host Workers and Durable Objects", there is an official image `docker.io/cloudflare/workerd` (amd64 and arm64), and a December 3, 2026 changelog announces self-hosted Durable Objects.

**What's missing or weak:**
- It is labeled experimental ("to gather feedback"), and `localDisk` is marked "subject to backwards-incompatible change".
- workerd is "not a hardened sandbox".
- **Images and Containers are not supported** (README), and R2 is experimental. So a self-hosted church needs:
  - a Typst sidecar (the Container image already is a plain HTTP server and could run in Docker Compose, bound as a service);
  - a resizing stand-in (back to sharp in a sidecar, or no resizing);
  - local disk instead of R2, which means code paths that differ from the hosted version.
- No PITR: backups are the church's job (copy the `.sqlite` files).

So "self-hosted" would mean Docker Compose with workerd plus two sidecars and SQLite files. That is workable, but it **replaces** today's Postgres self-hosted product rather than sitting beside it. Keeping both means two data layers, two sets of SQL, and two test suites forever.

## 8. Other notes

- Every permission is still enforced on the server, inside the Durable Object. The matrix proves it for the ported routes.
- The church's isolation is strong by construction: one database per church, no `church_id` column to forget. The one leak path is module-level state (section 2).
- Better Auth runs fine inside the object. Cookies are scoped to the church's host, so a session for one church is meaningless at another.

## 9. Recommendation: **stop** (for now)

The idea is sound and cheap to run. Stop because:

1. **The port is a rewrite of the data layer, not a driver swap.** Every transaction becomes synchronous by hand, with a silent failure mode if anyone forgets. Most raw SQL changes, dates need a church time zone everywhere, and module state must be audited for cross-church leaks. 7 to 10 weeks, before backup/restore and the audit hash chain.
2. **The audit log becomes tamper-evident at best, not append-only.** The Postgres role setup is a real guarantee we would give up.
3. **Self-hosting would split the product.** The only like-for-like self-host is experimental workerd plus sidecars, which would replace Postgres for self-hosted churches too. Keeping Postgres for them means maintaining two backends.
4. **The platform moved under me in one day:** a deprecated test package, a deprecated container scheduling mode, a CLI handover from wrangler to `cf`, an adapter that forces two Workers, and production-only limits. That cost is ongoing.

**What would change my mind:**
- A decision that MannaScript will be **hosted for many churches** (dozens or more) and that self-hosted churches can run **workerd + SQLite** instead of Postgres: one backend, not two. Then this design is the better product (isolation, cost, PITR, a church leaves with one file). Revisit when workerd's self-hosted Durable Objects leave experimental.
- An audit design you accept as equivalent: hash chain plus a retention-locked R2 copy of the chain head, verified on start.
- If we go, port with a lint rule or wrapper that makes `db.transaction` refuse a function returning a Promise, so the silent-commit trap can't recur.

## Clean-up

The deployed spike is still live and uses only fictional data:
- Workers `mannascript-spike` and `mannascript-spike-church`, with secrets `SPIKE_TOKEN` and `AUTH_SECRET`;
- R2 bucket `mannascript-spike-files`;
- the Container image `mannascript-spike-church-pdfcontainer`.

`wrangler delete` on both Workers and removing the bucket and image takes them all down.

## Torn down

**Date:** December 18, 2026. The answer was "stop for now", so everything the spike deployed was removed. Account `8f87e0984e7eebba6e9d7c830f5d5ea3`. Lists were taken with wrangler 4.176.0 and the Cloudflare API (Workers scripts, Durable Object namespaces, Workers custom domains, routes on every zone, R2, KV, Queues, D1, Containers and their registry).

**Before** (spike resources only; nothing with another name was bound to or named after the spike):
- Workers: `mannascript-spike` (secret `SPIKE_TOKEN`, assets, workers.dev subdomain on) and `mannascript-spike-church` (secret `AUTH_SECRET`, Images binding `IMAGES`, R2 binding `PHOTOS`, workers.dev subdomain on).
- Durable Object namespaces: `mannascript-spike-church_ChurchDO` (`de9e8c40...`, SQLite, the demo church data) and `mannascript-spike-church_PdfContainer` (`cdde4c56...`).
- Container application: `mannascript-spike-church-pdfcontainer` (`a0390d79-1180-4f2f-b3d0-c6282cb50ed9`), state ready, 0 live instances.
- Container image: `mannascript-spike-church-pdfcontainer:a99d9e9b`.
- R2 bucket `mannascript-spike-files`: 5 objects (4 demo photos and thumbnails, 1 statement PDF), no custom domain.
- No routes, no custom domains, no KV, Queues or D1 for the spike.

**Deleted, in this order:**
1. `wrangler delete --name mannascript-spike`, then `--name mannascript-spike-church`. That removed both Workers, their secrets and versions, and both Durable Object namespaces with their stored data.
2. `wrangler containers delete a0390d79-...` (the Container application, which wrangler warned would otherwise keep billing).
3. `wrangler containers images delete mannascript-spike-church-pdfcontainer:a99d9e9b`.
4. The 5 objects in `mannascript-spike-files`, then the bucket.

**After:**
- Workers scripts, Durable Object namespaces, R2 buckets, Containers, registry images, KV, Queues, D1: none named `mannascript*`. The account has no Durable Object namespaces at all now.
- `https://mannascript-spike.jeremy-8f8.workers.dev` answers 404 with Cloudflare error 1042 (no Worker), and so does the church Worker's workers.dev address.

**Left alone:** the Images binding is account-wide, not a resource of its own; with no Worker bound to it nothing can make new transformations. The token could not read the Images usage stats, so check Billing once to confirm the line is zero. Every other Worker, bucket, KV namespace, queue and database in the account belongs to other projects (none shared a name or a binding with the spike) and was not touched.

The code stays on the `spike/cloudflare` branch, unpushed.

# Progress

Plan: `docs/PLAN.md`. Run everything with `scripts/test.sh` (needs only Docker) and `scripts/smoke.sh`.

## Milestones

| # | Milestone | Status |
| --- | --- | --- |
| M1 | Scaffold and Docker: SvelteKit 3 (adapter-node), bundled Inter and Libre Caslon Text, Dockerfile with Postgres 17 client tools and Typst, `docker-compose.yml` (migrate, app, Postgres 17, optional Caddy), test container | Done |
| M2 | Schema and versioned migrations; audit log trigger; separate non-owner database user for the app | Done |
| M3 | Auth and roles: Argon2id, TOTP (chosen per account, can be required per account), per-role idle timeout, admin reset links, sign-in throttling, built-in roles from the PRD matrix, custom roles | Done |
| M4 | Audit log: one row per change, sign-ins, failed sign-ins, exports, imports, backups, restores, PDFs; append-only for every role; history visibility limited to records the reader can open | Done |
| M5 | People and households: fields, derived status, households, relationships across households, moves with history, custom fields, soft delete | Done |
| M6 | Church book: received and dismissed events with the clerk's wording, business meeting date, roll as of any date, salvation and baptism records, baptism elsewhere, pastoral notes | Done |
| M7 | Photos: crop in browser, sharp thumbnails with metadata stripped, permission-checked serving | Done |
| M8 | Directory and reports: search, filters, saved lists, directory, birthdays and anniversaries, clerk's report | Done |
| M9 | Giving records: units, envelope history, funds, contributions, giving unit page, fund report; invisible without a giving permission | Done |
| M10 | Import: CSV with column mapper, dry-run preview, row errors, no duplicates on re-run; Servant Keeper preset (unverified) with made-up fixtures | Done |
| M11 | PDFs with Typst: pictorial directory, letter of transfer, clerk's report | Done |
| M12 | Export zip, nightly pg-boss backups (30 days, optional S3), restore from the admin screen | Done |
| M13 | Permission matrix test, audit coverage test, Playwright end-to-end, demo seed, smoke test, README, polish against mockups | Done |

## Test counts at the last full run

- Type check: 0 errors.
- Unit: 142 tests (including the WCAG contrast check of every token pair, both themes).
- Integration: 472 tests in 44 files (includes the permission matrix over every API route and page for all 9 roles, the Giving panel check on member and household pages, and audit coverage of every mutating route).
- End to end (Playwright, Chromium): 27 tests.
- `scripts/smoke.sh`: passes from clean volumes.

## Phase 2 (plan: `docs/PLAN-phase-2.md`)

| # | Milestone | Status |
| --- | --- | --- |
| P1 | Batches and the counter's screen: counted totals first, keyboard entry by envelope with the name shown, loose cash line, balance before close, optional second-counter sign-off at the same screen, locked when closed, Treasurer reopens with a reason, deposit report PDF, counters see only their own open batch | Done |
| P2 | Noncash gifts (Form 8283 note) and quid pro quo (6115 receipt at the time of the gift, low-cost and token exceptions) | Done |
| P3 | Year-end statements (IRC 170(f)(8)), January 31 target shown | Done |
| P4 | Faith promise | Done |
| P5 | Cutover and polish | Next |

## Workflow fixes (prompts/workflow-fixes.md)

| # | Group | Status |
| --- | --- | --- |
| 1 | Add a person and their membership in one step | Done |
| 2 | Shorter add form | Done |
| 3 | Baptized elsewhere: accepted or needs baptism here | Done |
| 4 | Gift entry: fewer keystrokes, no wrong method | Done |
| 5 | Totals count only closed offerings and imported history | Done |
| 6 | No one-click deletes in giving history | Done |
| 7 | Remove stale phase 2 wording | Done |
| 8 | One Giving section, simpler dashboard | Done |
| 9 | Every name is a link | Done |
| 10 | Small fixes | Done |
| 11 | Members and Visitors as separate pages | Done |

## Visitation (prompts/visitation.md)

| # | Milestone | Status |
| --- | --- | --- |
| V2 | Permission visitation.log and the Visitation team role | Done |
| V1 | Visit records, Saved writes the salvation record | Done |
| V3 | The Visitors page filled in | Done |
| V4 | Follow-up lists and the dashboard | Done |
| V5 | Visitation night sheet | Done |

## Giving from people (prompts/giving-from-people.md)

| # | Group | Status |
| --- | --- | --- |
| G1 | Record a gift (one gift outside any offering, Treasurer only) split from Record an offering; Direct on the giving unit page; Gifts outside offerings list for bank deposits; corrections by void with a reason | Done |
| G2 | Giving panel on member and household pages (giving.view only): unit and envelope, this year by fund, pending, last gift, faith promise, last five gifts; Record a gift, Noncash gift, Statement, New envelope number, Faith promise; Set up giving with the next free envelope | Done |
| G3 | A statement for one giver, any time: calendar year or date range, preview then Issue, kept as a run of one, reprints byte for byte, email with an audit row | Done |

## UI restyle (prompts/ui-restyle.md)

| # | Group | Status |
| --- | --- | --- |
| 1 | Tokens (light and dark sets), Atkinson Hyperlegible Next bundled, Inter removed, theme per user (system, light, dark) with no flash, sidebar switch and account choice working without JavaScript, print and PDFs light, large type scaled by rem | Done |
| 2 | Shell and building blocks: navy sidebar card, top bar under 900px, Section, buttons, fields, tables, tiles, pills, Modal | Done |
| 3 | Forms: named sections, stacked fields, sticky footer; person form status fix | Done |
| 4 | Pages reworked into section cards | Done |
| 5 | Checks: contrast, screenshots, theme tests, keyboard | Done |

Restyle screenshots (light and dark, 1440px and 390px) are in `docs/screenshots/restyle/`; recapture with `RESTYLE_SHOTS=1` and `tests/e2e/restyle-shots.spec.ts`.

**Left out of the restyle, and why**

- Mobile is kept simple, as the prompt allows: under 900px the sidebar becomes a top bar with a menu button and everything stacks; there is no phone-specific layout beyond that.
- A folded section hides its header actions too (they live inside the fold so they come after the title in tab order); unfolding brings them back.
- List pages (Members, Visitors, Households, roll, funds, offerings, users, audit) keep one table on a card rather than folding sections: a list is one piece of content, and a fold would only add a click.
- The keyboard-first offering entry screen keeps its compact single row and the "Blank for cash" placeholder; counters type through it without the mouse, and stacking it would slow them down.
- The bundled font is the Latin subset of Atkinson Hyperlegible Next; a name with letters outside it (Greek, Cyrillic) falls back to the system font for those letters.
- Screenshots cover the six mockup screens plus the dashboard, Members list and sign-in; the other pages were checked by eye in the test runs, not saved.

## Record an event (prompts/record-event.md)

| # | Item | Status |
| --- | --- | --- |
| 1 | One "Record an event" dialog for Saved, Baptized and every church book entry, groups shown by permission, fields following the choice; received by experience and baptism records the baptism and an optional salvation in one transaction; letter or statement can add a baptism elsewhere; the old spiritual record dialog removed; Visitors page uses the same dialog | Done |

## Navigation (prompts/navigation.md)

| # | Part | Status |
| --- | --- | --- |
| 1 | Grouped menu (People, Church book, Visitation, Giving, Settings) that folds, remembers folds on the device, keeps the current group open, collapses one-link groups, and has landing pages; same tree in the phone menu | Done |
| 2 | One Settings: My account, Church details, Users, Roles and permissions, Custom fields, Import, Backups, Audit history under /settings; every old /admin and /import address redirects permanently | Done |
| 3 | Lucide icons throughout (menu, section tiles, verb buttons, controls), listed in BRAND.md | Done |
| 4 | To-do badges (stale visitors, my overdue follow-ups, needs baptism (now Baptism not recorded), open offerings over two days, users without required two-factor, off-site backup trouble), cached 60 seconds per user and cleared when the user saves | Done |

Sidebar screenshots per role, light and dark: `docs/screenshots/navigation/`.

**Navigation: left out.** The Church roll badge (no "waiting for a business meeting" state exists). The Groups link, the Deposits link and the Gifts outside offerings badge came with prompts/groups-tags-deposits.md.

## Groups, tags and deposits (prompts/groups-tags-deposits.md)

| # | Part | Status |
| --- | --- | --- |
| 1 | Groups: classes, ministries, committees and teams; Sunday school tables migrated (same ids, counts checked by a test); groups.view and groups.edit; leaders see and take attendance for their own groups; group page (about, leaders, members, attendance, history), roster PDF with or without photos, copy emails, CSV; Groups on member and household pages | Done |
| 2 | Tags on people and households: one tag per name whatever the case and spacing, type-ahead on person and household pages, bulk add and remove from Members, Visitors and Households, filters (all or any) kept in the URL, #tag in list search, pills on rows and in the directory screen, Settings › Tags with counts, rename and merge, printed directory off unless the church turns it on | Done |
| 3 | Bank deposits: start a deposit, tick closed offerings and direct gifts, currency and check totals, deposit slip PDF, mark deposited with a bank reference (locks it), a later void shown as a difference with a note, deposits by month, Not yet deposited list and badge | Done |

## Church branding and visitor cards (prompts/church-branding.md)

| # | Part | Status |
| --- | --- | --- |
| 1 | Branding: short name, tagline, contact block (address, city, state, ZIP, phone, email, website, pastor), service times, primary and accent colors with a live sample and a contrast warning, logo upload (PNG, JPG or a safe SVG; trimmed, at most 1200px, 1-bit copy; preview on light and dark), Print sample. Every printed piece uses the church letterhead, logo and colors, falling back to MannaScript's mark; the directory has a cover with service times and pastor and a running header with the short name; statements reprint as issued. Logo and short name on sign-in and in the sidebar. | Done |
| 2 | Visitor cards: front (logo and short name, name, household with ages, address in big print, phones, first visit, invited by, reason, assignment, last visit, assigned to, household notes cut to fit, salvation and baptism only with spiritual.view) and back (visit report with outcome boxes, note lines, QR code to Record a visit); one per 4 × 6 card or four per letter sheet with cut marks and mirrored backs, last choice remembered per user; printed from the person page, Visitors, the follow-up lists and the visitation night sheet; one audit row per print naming everyone | Done |

## Deployment (prompts/deployment.md)

| # | Part | Status |
| --- | --- | --- |
| 1 | Safe behind a proxy: TRUSTED_PROXY (none, caddy, cloudflare) trusted only from the proxy container; app port on 127.0.0.1 unless APP_BIND says otherwise; cloudflared tunnel profile; HSTS and secure cookies over https; a content security policy on every page (checked by a browser test over every menu page); camera allowed only on photo pages; new installs require two-factor for giving roles, with a warning card for administrators on a public address left at per-account; /healthz with a rate limit, used by the Docker health check | Done |
| 2 | Google sign-in (only when configured; no sign-up; verified email must match an active user; refusals audited with the email only; the two-factor code still asked after Google when required; connect and disconnect in My account, administrators disconnect in Users) and passkeys (add, name, see last use, remove; sign in with no password; user verification required, so it counts as two-factor; administrators remove a user's passkeys; the last way to sign in can't be removed). The sign-in method is in every sign-in audit row. | Done |
| 3 | Encrypted off-site backups: age encryption to BACKUP_AGE_RECIPIENT before upload (streaming), upload refused with a clear error when no key is set, Settings › Backups shows the last off-site copy, size and encryption, a warning and menu mark when the last good copy is over 2 days old, a daily email to administrators while it lasts, and scripts/restore-offsite.sh (with scripts/restore-offsite.mjs) to download, decrypt and restore into a fresh stack | Done |
| 4 | docs/DEPLOY.md (server, Cloudflare tunnel, Access for SSH, WAF rule, email records, Google OAuth client, R2 or B2 with lifecycle, age keys, monitoring, updates and rollback, quarterly restore drill, several churches later), deploy/.env.production, deploy/cloud-init.yaml, deploy/update.sh and deploy/rollback.sh; scripts/drill-offsite-restore.sh and scripts/drill-update-rollback.sh exercise the restore, update and rollback commands on Docker | Done |

### Deployment: what was run, and what is left to do by hand

Run while writing (on Docker Desktop, not a VPS):

- `scripts/drill-offsite-restore.sh`: demo church, a real backup encrypted with a fresh age key and sent to an S3 stand-in (Adobe S3Mock, since MinIO images are no longer on Docker Hub), the stack's volumes deleted, `scripts/restore-offsite.sh` with the private key, 64 people before and after. Passed.
- `scripts/drill-update-rollback.sh`: `deploy/update.sh` to a tag on a scratch clone (pre-update backup, new pinned image, /healthz), a person added, `deploy/rollback.sh` (old image, pre-update data, the person gone). Passed.
- `docker compose config` with no Cloudflare or Google settings (the app publishes on 127.0.0.1 only) and with `--profile tunnel`; `deploy/cloud-init.yaml` parsed as YAML.
- `scripts/smoke.sh` from clean volumes (see test counts above).

Not done here, to do by hand:

- **Walk DEPLOY.md through on a throwaway VM** (cloud-init, ufw with no inbound ports, SSH through the tunnel, the first start) and fix anything that differs. The prompt asked for this; it can't be done from this machine.
- **Cloudflare dashboard:** create the tunnel and its public hostnames (`book` to `app:3000`, `ssh` to `172.17.0.1:22`); Zero Trust login method Google; the Access application for SSH with the named-email allow list; the WAF rate-limit rule on `POST /sign-in`; Always Use HTTPS and SSL mode Full; the R2 bucket, its 30-day lifecycle rule and a bucket-scoped API token; DNS records for SPF, DKIM and DMARC.
- **Google Cloud console:** the OAuth consent screen (internal or external, scopes openid, email and profile only) and the Web application OAuth client with the redirect URL `https://<book address>/auth/google/callback`; separately, the OAuth client Cloudflare Access asks for.
- **Email provider:** add the domain and copy its records into Cloudflare DNS.
- **A laptop:** `age-keygen`, the public key into `.env`, the private key into two offline places.
- **An uptime monitor** on `/healthz` every 5 minutes.


## Demo fixes (prompts/demo-fixes.md)

| # | Part | Status |
| --- | --- | --- |
| 1 | Edit and Delete on each salvation and baptism row (member page and Spiritual records list) for spiritual.edit; Edit reopens the Record an event dialog prefilled; Delete names the record ("Delete Caleb Demoford's baptism, March 3, 1985?"), says when a Saved visit or a received by experience and baptism entry points at it, deletes only the record, clears the visit's link (audited), and keeps the whole record in the audit row | Done |
| 2 | No rebaptism: the accepted / needs baptism here choice removed from Record an event (Baptized and the letter or statement baptism elsewhere), the API, imports and seed; the Needs baptism report and `/api/v1/reports/needs-baptism`, its dashboard card, the Members filter and chip removed; migration 0017 drops `spiritual_record.accepted` (records keep their church name); the badge is now "Baptism not recorded" (members received by experience and baptism with no baptism record), listed on Spiritual records. The add-person form, join page and visitor cards had no such choice. | Done |
| 3 | Add an existing person to a household: "Add a person" on the household page opens a dialog (someone already in MannaScript, by type-ahead name search showing household and status; or someone new, the add-person form); relationship to the head (spouse, child, parent, other) sets the household role and records the family link with the head; "Moves Benjamin from the Demoford household. That household keeps its history."; keep or archive a household the move leaves empty; same move as the person page, whose "Move to another household" now has a type-ahead household search with "Start a new household" | Done |

**Demo fixes: left out.** No Playwright test for the new dialogs (the prompt asked for API-level tests; the dialogs are covered by the visitation and polish screenshots later). "Archive" a household is the existing soft delete, so an archived household disappears from lists the same way a removed one does; there is no separate archived view. The API keeps an emptied household unless asked to archive it (see DECISIONS).

## Removing users (prompts/delete-users.md)

| # | Part | Status |
| --- | --- | --- |
| 1 | Disable and Enable as explicit actions on the user's row and in the edit dialog (the "Can sign in" checkbox is gone); sessions end at once on Disable; one audit row each (`disable`, `enable`) | Done |
| 2 | Delete: a user who never did anything (only their own sign-ins, two-factor setup and settings) is removed with everything that belongs only to them; anyone else is soft deleted (`deleted_at`): password, two-factor, passkeys, Google link, sessions and reset tokens wiped, roles removed, person link cleared, email freed, name kept on their history; hidden from Users, pickers and assignment lists, listed read-only under "Show deleted"; the confirmation names the person and the kind of delete ("Their name stays on the 42 records they worked on") | Done |
| 3 | Guards: admin.users only; no disabling or deleting yourself; at least one active administrator; open follow-ups must be handed to another active user or left unassigned first | Done |
| 4 | Audit: one row per disable, enable and delete, recording what was wiped (counts and flags, never the secrets) | Done |

## Visitation teams (prompts/visitation-teams.md)

| # | Part | Status |
| --- | --- | --- |
| 1 | Visitation workers are people: a person can be marked a visitation worker, with optional phone and email for visitation (person form, Visitation section); a person linked to a user with visitation.log is a worker without the mark; teams are groups of kind "Visitation team"; follow-ups and visits are assigned to a worker or a team (`follow_up_person_id` / `follow_up_team_id`, `assigned_person_id` / `assigned_team_id`), shown by name everywhere; "Assigned to me" covers the user's person and teams; who went is picked from the workers; migrations 0019 and 0020 move user assignments to the user's person (creating and linking one when missing) and write the migration report to the audit log | Done |
| 2 | My visits (`/visits/mine`), built for a phone: my stops and my teams' stops grouped by overdue, tonight, this week and later; a household is one stop; name, household, address with Directions (geo: on Android, Apple Maps on iOS, Google Maps elsewhere), tap-to-call, why, last visit with its note, household notes; never pastoral notes or giving, salvation and baptism only with spiritual.view; Record visit fills in today, me and my teammates; "Done for now" on Record a visit closes the follow-up; in the menu under Visitation; the landing page for users whose only role is the Visitation team | Done |
| 3 | Visit links for workers without an account: Visitation › Send visit link picks a worker, their stops and until when (11:59 pm tonight by default, at most 7 days), and shows the link once with a QR code to share or copy (and Email when email is set up and the worker has an address); active links list with Revoke. `/v/<token>`: random 32-byte token stored as its SHA-256, only name, address and directions, phone, why and household first names, nothing else reachable; expired or revoked links say "This link has expired. Ask your visitation leader for a new one."; rate limited (120 requests a minute, 20 unknown tokens in 10 minutes, then 429); noindex, no-store and no-referrer. Reports from a link wait in Visit reports to review (menu badge) until a leader approves (the visit, and a Saved salvation, through the usual path), edits and approves, or rejects. Audit rows for link creation, opens (once an hour), reports, approvals, rejections and revokes | Done |
| 4 | Visit sheets replace the 4 by 6 visitor cards (template, layout choice, saved `card_layout` preference and tests removed; migration 0022): half-letter, two to a landscape letter page, one side, a dashed cut line down the middle; top half the church mark and name, the name at 22 pt, household first names, address at 16 pt with phones, why, last visit, spiritual status only with spiritual.view; bottom half the report (date, who went, outcome boxes, note lines) and a QR code to the stop in My visits (`/visits/mine?stop=`, shown first even when it is not one of mine), or to the worker's visit link when printed from Send visit link; body text 12 pt or more; never notes or giving. Printed from a person's page, Visitors (selected people), the follow-up lists, My visits and the visitation night sheet (route order); one audit row per print naming everyone | Done |

Tests: `visitation-workers.test.ts` (migration from user to person assignments on a scratch database, workers, teams, assignment, "Assigned to me", who went, no access for workers), `my-visits.test.ts`, `visit-links.test.ts` (only its stops and fields, headers, expiry, revoke, rate limit, pending until approved, approval writes the visit and the salvation), `visit-sheets.test.ts` (PDF text snapshots with and without spiritual.view), and `tests/e2e/visitation-teams.spec.ts` on a 390 by 844 screen (record a visit from My visits; open a visit link, report, approve as the leader). Screenshots in light and dark: `docs/screenshots/visitation/`.

**Visitation teams: left out.** SMS for visit links waits for the planned messaging work (the prompt says so). Visit links were tested on the local stack only: they need HTTPS on the church's own domain before real use. (Since visitation-fixes, every printed sheet's QR code is a visit link.) There is no separate "visitation leader" permission; visitation.log covers it (see DECISIONS).

## Polish pass (prompts/polish-pass.md)

Before and after screenshots: `docs/screenshots/polish/` (`before-*` from the commit before the pass, `after-*` from `tests/e2e/polish-shots.spec.ts`).

| # | Item | Status |
| --- | --- | --- |
| 1 | Slashed zeros: the font has no feature to turn the slash off, so the zero is redrawn as a plain ring in the bundled Atkinson Hyperlegible Next files (`scripts/fonts/unslash-zero.py`, font URLs versioned); tabular numbers in every table cell and `.money` | Done |
| 2 | Recent changes name the record and link the name ("Demo Clerk updated Caleb Demoford"; "recorded Received by letter for ...") | Done |
| 3 | Tag field placeholder: "for example piano" | Done |
| 4 | Sidebar: group names and top links stay on one line with a smaller group badge, a slightly wider sidebar and tighter padding; long Visitation labels shortened (Follow-up, Night sheet, Visit reports) | Done |
| 5 | One "Record an event" (the header); the Church book and Spiritual records sections get "Add" with their icon, opening the dialog on that section's choices | Done |
| 6 | One "Edit" in the header; Contact's button is "Edit contact" and opens the form at `#contact` | Done |
| 7 | Giving: the top tabs are gone; "Giving units" is the first Giving link in the sidebar, the one menu | Done |
| 8 | Import buttons removed from Members and Giving units; a short import link stays in the empty state | Done |
| 9 | "Require a second counter" moved to Settings › Church details › Giving (Church details opens to giving.edit for that section only); Offerings shows a one-line note with a link when it is on | Done |
| 10 | Visitors rows: Record a visit stays as the one button; Assign, Record an event and "Receive as member" (was Join, also on the person page) move to a keyboard-accessible "More" menu (arrows, Escape, focus back to the button; floats above the table) | Done |
| 11 | Visitors filters in one wrapping bar (search, Type, Follow-up, Source, tags) with an "Active filters" line: each filter removable, and Clear all | Done |
| 12 | The unexplained yellow stripe is gone; the status pill and the "Not contacted" chip say it | Done |
| 13 | Status is hidden on Members when every row has the same status (the church roll), and Kind on Giving units when every unit is the same kind | Done |
| 14 | Household names in list columns drop "household" (Members, Visitors, Households); the household's own page keeps the full name | Done |
| 15 | Giving units search as you type (after a short pause); Enter still searches at once | Done |
| 16 | The member page shows Pastoral notes only to those who can read them; no locked card | Done |
| 17 | Letter of transfer shows only when there is a dismissal by letter (no dimmed button) | Done |
| 18 | Dashboard counts: the stale and My follow-ups cards were already links to their filtered Visitors lists, and Saved but not yet baptized links from its title; checked, no change needed (polish-pass-2 item 5 adds names to every card) | Done |
| 19 | All Svelte "state_referenced_locally" warnings fixed: values copied from `data` or props once are now `$derived` (writable, so forms still edit them, and they reset when the page's data changes, still rendered on the server); search boxes take the address's search on Back, Forward or Clear all unless someone is typing in them; the quoted attribute and the unused `.divider` CSS are gone. `tests/e2e/form-state.spec.ts` goes from one member's edit page to another's without a reload and checks the fields | Done |
| 20 | `config.alias` removed: `#lib/...` subpath imports everywhere (package.json `imports`, tsconfig `paths` for the type checker, and Vite's own `resolve.alias` so the client build resolves them too) | Done |
| 21 | The build is clean: `pnpm check` runs svelte-check with `--fail-on-warnings`, and `pnpm build:check` (`scripts/build-check.mjs`) fails on any warning in the build log; both run in `scripts/test.sh check` and `all` | Done |

**Polish pass: left out.** Nothing moved to OPEN-ITEMS: every item was fixed. Item 18 needed no change (the cards already linked).

## Polish pass 2 (prompts/polish-pass-2.md)

Checks: `tests/e2e/polish-two.spec.ts` (desktop, and 400px where it is about layout). Screenshots: `docs/screenshots/polish-2/`.

| # | Item | Status |
| --- | --- | --- |
| 1 | Household page: "Add a person" only in the People card, "Edit" only in Address and phone; the header keeps Add photo | Done |
| 2 | Household Groups card: each group once with the household's people after it ("Adult choir (sample): Caleb, Martha") | Done |
| 3 | Visits and follow-up: one "Print visit sheets" at the top, for everyone on the page | Done |
| 4 | No "None" as a value: missing values are quiet Add links that open the right field ("Add a home phone", "Add an email"); card subtitles no longer repeat the empty state (Tags, Groups) | Done |
| 5 | Dashboard follow-up cards each list up to 5 linked names and "See all N"; a zero card says what zero means ("Nothing assigned to you.") | Done |
| 6 | "Assigned to: Nobody" is an Assign link that opens the worker and team picker in place | Done |
| 7 | Tall dialogs keep a sticky footer with the primary button; Record a gift and Record an offering show "Total $0.00" beside Save; Record an event too | Done |
| 8 | Closing a dialog after typing (Escape, Close, Cancel) or leaving a full-page form (person, visit, join, Church details) asks "Discard your changes?", Keep editing the default | Done |
| 9 | Enter submits single-line forms (native, checked); Escape closes a dialog through the discard check; "/" puts the cursor in the page's search box when not typing | Done |
| 10 | Textareas start tall enough for their text (`field-sizing: content`, and rows on the statement wording for browsers without it) | Done |
| 11 | Sidebar: only the group with the current page opens; groups the user opens or closes are remembered (localStorage, wrapped in try/catch); tighter spacing so every group fits at 768px tall | Done |
| 12 | 404s render inside the layout ("That page doesn't exist.", a search box, a link to the dashboard); /visits and /visitation go to /visitation/follow-up (My visits for someone with only visitation.log), /people to /members. Not done: /giving to /giving/offerings (see OPEN-ITEMS) | Done, one redirect left out |
| 13 | Directory: "City, ST ZIP" stays together on screen and in the pictorial directory PDF; the street wraps | Done |
| 14 | Directory "Include visitors" is a switch that shows on or off, like the Groups chips | Done |
| 15 | Report tables are capped at 560px so each number sits by its label | Done |
| 16 | "Export everything I can see" is now "Download my data" in Settings (Backups for administrators, My account for everyone who may export); Reports keeps a one-line link | Done |
| 17 | Below 640px, Members, Visitors, Households and Visits and follow-up stack each row: name and status, then household and phone, the action on the right | Done |
| 18 | Due dates: "Due today", "Due tomorrow", "2 days late", or "Due Dec 24"; a chip only when overdue | Done |

## Visitation fixes (prompts/visitation-fixes.md)

| # | Item | Status |
| --- | --- | --- |
| 1 | Assign pickers are a type-ahead (`AssigneePicker`, `GET /api/v1/visitation/assignable?q=`) over every living member and attender: teams, then "Visitation workers" (and team members), then "Everyone". Used by Visitors › Assign, Follow-up's in-place Assign, Record a visit's "Who follows up", and Send visit link's Worker; "Who went" searches the same way. Picking someone not yet a worker marks them one (audited); visitors and prospects are refused | Done |
| 2 | The night sheet's filter lists the assignees who have stops | Done |
| 3 | Person form: the Visitation section is gone; a "Visitation worker" checkbox ends Church status, with the visitation phone and email shown only while it is ticked. A person's Visits card has a "Visitation worker" switch (people.edit, members and attenders) that saves at once and says "Saved" | Done |
| 4 | Every printed sheet's QR is a visit link (`linksForPrint`): one per assignee, a team's leader standing in for a team, reused on a reprint (tokens kept sealed, migration 0023); unassigned stops share a worker-less link whose report asks "Your name". The print dialog asks "QR codes work until" (11:59 pm tonight, at most 7 days), printed small under each code; the QR is a PDF link. Printing is a POST and needs visitation.log | Done |
| 5 | Send visit link lists printed links as "Printed sheets, <weekday>". A signed-in user who records visits sees "Open in My visits" on a link. Unknown, expired and revoked links answer 404 with the plain "This link has expired." page (`src/routes/v/+error.svelte`) | Done |

Tests: `visit-sheets.test.ts` (links in the PDF, reuse, worker-less link and "Your name", 7-day limit, POST only), `visit-links.test.ts` (visitor refused as worker, 404 for expired and revoked), `visitation-workers.test.ts` (assigning an attender marks them a worker; a prospect is refused), the permission matrix (`/api/v1/visitation/assignable`, POST visit sheets), and `tests/e2e/visitation-teams.spec.ts` (print, open the QR link signed out, report, pending for the leader).

## Global search (prompts/global-search.md)

| # | Item | Status |
| --- | --- | --- |
| 1 | "Search people and households" at the top of the sidebar, a search button beside Menu at phone width (full screen panel), Ctrl/Cmd+K from anywhere (even in a field), and "/" opens it on a page with no search box of its own; Escape closes and returns focus. Hidden without people.view | Done |
| 2 | Matching ignores case and accents: first, last and preferred name, "first last" and "last, first", email, phones by digits only; households by name, street, city and home phone; an envelope number ("231", "#231") for giving.view only, never an amount; soft-deleted rows never appear | Done |
| 3 | Results: People then Households, 8 each, "See all ... matching" links; exact, starts with, contains, then other matches; members and visitors above former and deceased; avatar, name with preferred name, status chip, household, the phone that matched; matched text highlighted; arrow keys, Enter, Ctrl/Cmd+Enter in a new tab | Done |
| 4 | Empty field shows Recent (8, per user per browser, cleared on sign-out); no results offers Add a visitor and Add a member (people.edit) with the name filled in | Done |
| 5 | `GET /api/v1/search?q=&limit=` (people.view, 300 a minute per user, not audited); `search()` in `services/search.ts`; the people and households lists, `searchPeopleBrief` and the visitation picker share the matching; migration 0024 (unaccent, pg_trgm, `f_unaccent`, trigram indexes) | Done |

Tests: `tests/unit/searchQuery.test.ts`, `tests/integration/search.test.ts`, the permission matrix, and `tests/e2e/global-search.spec.ts`. Note for the MCP pass: expose `search()` as the `search` read tool. Left out: maiden name (no such field; see DECISIONS).

## Coming soon (prompts/coming-soon.md)

| # | Item | Status |
| --- | --- | --- |
| 1 | Planned items in `NAV_TREE` with `soon: true`, a blurb and a summary: Services and events (Attendance, Events, Check-in), People (Serving schedule, Prayer list, Member portal), Visitation (Bus ministry, Plan a visitation night), Giving (Missionaries), Reports (now a group: Reports, Custom reports), Messages (Email and text), each with the permissions in the prompt | Done |
| 2 | Sidebar: Soon links muted (sidebar secondary text color), an outline "Soon" pill where a count would go, read as "Attendance, coming soon"; an all-Soon group shows the pill on its heading | Done |
| 3 | `/soon/<slug>`: icon, name, "Coming soon", the summary, "Back to the dashboard"; nothing to fill in. The normal 404 for an item the user could not see, an unknown slug, or with the setting off; SHIPPED in nav.ts redirects shipped slugs | Done |
| 4 | `visibleNav`: Soon links come last, do not count toward the one-link rule, and never make an empty group visible unless the whole group is Soon (Reports keeps its group, see DECISIONS) | Done |
| 5 | Landing pages list Soon items in their own "Coming soon" section (new /services and /messages pages; /people and /visitation still redirect) | Done |
| 6 | Never counted in a badge; not in global search or MCP (neither reads the Soon items) | Done |
| 7 | Settings, Church details, Menu: "Show coming soon features in the menu" (on by default, admin.settings, saved in the church settings as `showSoon`, audited like other church settings) | Done |
| 8 | A note at the top of nav.ts on what to do when a feature ships | Done |

Tests: `tests/unit/nav.test.ts` (Soon links last, the one-link rule, all-Soon groups, Reports, the setting, permissions, no badges; per-role menu snapshots updated), `tests/integration/coming-soon.test.ts` (the page, 404s, landing sections, the setting), the permission matrix (/services, /messages, /soon/[slug]), and `tests/e2e/coming-soon.spec.ts` (pill and screen-reader name, the page, setting off hides links and gives a 404). Screenshots: `docs/screenshots/navigation/sidebar-soon.png`, `soon-events.png`.
## Sortable tables (prompts/sortable-tables.md)

| # | Item | Status |
| --- | --- | --- |
| 0 | Misaligned headers: the stacked-list modifier is `t-stack`, not `stack` (the layout utility); `tests/e2e/table-headers.spec.ts` checks header and column edges at 1280px on Follow-up, Members, Visitors and Households. No other class is used both as a layout utility and as a component modifier (forms with `row` and `stack` use them as layout on purpose) | Done |
| 1 | One shared sort (`TableSort`, `SortTh`, `SortBar`, comparator `src/lib/sort.ts`) on every list table: Members (both views), Visitors, Households, Follow-up (one sort for every section), Roll, Spiritual (both), Groups, a group's attendance, Giving units, a giving unit's pending gifts and history months, Offerings, an offering's entries, Gifts outside offerings, Deposits (waiting, and the months), a deposit's items and candidates, Faith promise, Funds, Statement runs, a run's statements, Giving by fund (Reports), the giving panel's last gifts, Settings: Users (and deleted users), Roles, Tags, Custom fields, Backups, and the audit log (Settings and a person's history) | Done |
| 2 | Header is a button inside the `<th>` with `aria-sort`; arrow only on the sorted column, a faint two-way arrow on hover; screen readers hear "Due, sorted ascending, button". Checkbox, action and menu columns are not sortable | Done |
| 3 | Values: names last then first, dates as dates with blanks ("Not contacted") last both ways, money and counts as numbers, statuses in church order, text ignoring case and accents with natural numbers; ties keep the default order | Done |
| 4 | Defaults unchanged (Follow-up by due date, Members by name, statement runs newest first); "Reset sort" only when the sort is not the default; the sort is in the URL and remembered per table per browser | Done |
| 5 | Phone width: stacked lists (Members, Visitors, Households, Follow-up) show a "Sort by" select | Done |
| 6 | Paged lists sort on the server: the audit log (whitelisted columns; offset paging while sorted). Printing visit sheets follows the order on screen | Done |

Not sortable, on purpose: the Church book summary on Reports (rows of totals with no column headers), the CSV import's column mapping (a form, in the file's column order) and its preview counts (four fixed rows), and the audit log's Details column.

Tests: `tests/unit/sort.test.ts` (last-name order, dates with blanks last both ways, money, status order, natural numbers, accents, stable ties), `tests/integration/audit-sort.test.ts` (the paged audit log sorts on the server, whitelisted columns only, by offset), and `tests/e2e/sortable-tables.spec.ts` (Members, Follow-up, Offerings and Statements: a header clicked twice, order and aria-sort, kept on reload and remembered, Reset, "Due, sorted ascending", and the Sort by select at 400px).

## MCP (prompts/mcp.md)

| # | Item | Status |
| --- | --- | --- |
| 1.1 | `/mcp` with the official TypeScript SDK (Streamable HTTP, stateless); 404 while Settings › Church details › Integrations is off (off by default), with the plain-words warning that tool results go to the AI service | Done |
| 1.2 | OAuth 2.1: code flow with PKCE (S256), dynamic client registration, protected-resource and authorization-server metadata; consent through the normal sign-in and two-factor (own minimal server, see DECISIONS) | Done |
| 1.3 | Scopes `mannascript:read` and `mannascript:write`, explained in plain words on the consent screen | Done |
| 1.4 | Access tokens (1 hour), rotating refresh tokens (30 days), hashed; Settings › My account › Connected apps with last use and Disconnect; administrators see and disconnect any user's apps in Users; disabling or deleting a user revokes every token | Done |
| 1.5 | Personal access tokens (name, scopes, up to 90 days, shown once) under Connected apps; same rules and audit | Done |
| 1.6 | Rate limits per user and per token, result size cap (100,000 characters), HTTPS required except on localhost, refusals logged and audited | Done |
| 2.1 | Read tools (`src/lib/server/mcp/tools/read.ts`), each calling the page's own service with the user's Actor: `search_people` (global search, or the people list for status, tag and household filters), `get_person`, `get_household`, `list_visitors`, `my_visits`, `birthdays_and_anniversaries`, `church_roll`, `list_groups`, `get_group`, `giving_summary`, `fund_totals`, `offerings_status`, `recent_changes` | Done |
| 2.2 | Per-field rules: spiritual records only with spiritual.view, giving only with giving.view; pastoral notes and household notes never; tools a role can never use are not listed | Done |
| 2.3 | Compact JSON with a one-line summary; long lists paged (limit 1 to 100, next_offset); one audit row per call (action mcp, entity mcp or mcp:giving, the tool and the ids); MCP calls stay out of the dashboard's recent changes | Done |
| 3.1 | Write tools (`mannascript:write`), each through the same service as its page: `record_visit` (createVisit; Saved writes the salvation), `assign_follow_up` (setFollowUp), `add_tag` and `remove_tag` (the tags service, person or household), `add_person` (addPerson with joining visitor only, new or existing household), `record_spiritual_event` (recordEvent, saved or baptized, with the one-salvation and one-baptism-here rules). Annotated not read-only and not destructive (idempotent for the tag and follow-up tools); each returns what changed and a link to the record | Done |
| 3.2 | Nothing deletes, voids, merges, moves money or changes membership status; write tools are listed only for a token with the write scope and a user with the permission (the service still checks every call) | Done |
| 4.1 | `church_overview` resource (`mannascript://church/overview`): church name, place and service times, the user's roles, permissions, scopes and tools, active funds (giving permissions only, no amounts), groups (group permissions), visitation teams | Done |
| 4.2 | Prompts `weekly_follow_up`, `visitation_night_plan` (optional teams) and `giving_report` (giving.view only; optional from and to), naming the tools to use and asking before any change | Done |

Tests: `tests/integration/mcp-oauth.test.ts` (off means 404, metadata, registration, the code flow with sign-in and two-factor, PKCE and code reuse, refresh rotation and reuse, revoke, Deny, personal tokens, Connected apps, tokens ending when MCP is off or the user is disabled), and the permission matrix rows for `/api/v1/apps`. `tests/integration/mcp-read.test.ts`: every read tool against every demo role, no pastoral or household notes, giving and spiritual fields by permission, answers matching the pages, refusals audited, audit rows per call, paging and the size cap. `tests/integration/mcp-write.test.ts`: write tools hidden and refused without the write scope, listed per role, annotations, each tool against the same route in the app (records and audit rows), one mcp audit row per call (refusals too), the duplicate rules for salvation and baptism, church_overview by permission, and the prompts each role sees. `tests/e2e/mcp.spec.ts`: turning MCP on, a personal token made and disconnected, and the consent screen returning to a local app. Setup and the tool list: `docs/MCP.md`.

## Service attendance (prompts/sunday-school.md, "Service attendance")

| # | Item | Status |
| --- | --- | --- |
| 1 | Services card in Settings › Church details (admin.settings): name, day, time, on or off, order (Up and Down); defaults from migration 0026; services are turned off, never deleted | Done |
| 2 | Record a count (`/attendance`, phone first): today, the service nearest now, one big total, optional children and visitors, a note, Other for a special meeting by name; saving again corrects the count, keeping the old number in the audit history and who changed it | Done |
| 3 | Sunday school's number from the class reports (sum of present); its head count is read-only once any class reported, and the report uses the classes' total | Done |
| 4 | `attendance.record` and `attendance.view` (Administrator, Pastor, Clerk) as a new area of the access table, and a new Usher role (record only) on the roles screen; an Usher alone lands on the count form | Done |
| 5 | Attendance report (`/attendance/report`, linked from Reports): per service the latest, 4-week and year averages, high and low, same week last year, year total; one line chart per service; every week; months; special meetings; every table sorts. Dashboard: "Last Sunday: 142 morning, 87 evening" with the change from the week before | Done |
| 6 | Navigation: Services and events holds Record a count and Attendance report; Attendance is no longer Soon (`/soon/attendance` redirects); Events and Check-in stay Soon | Done |
| 7 | MCP: `attendance_report` (attendance.view) and `record_service_count` (attendance.record, audited with source mcp); a token with no tools gets an empty tools list | Done |
| 8 | Demo: 26 weeks of counts for each service, the same weeks a year earlier, one special meeting, and `usher@example.org` | Done |
| 9 | The save takes a signed-in user or a pass (`saveCount(by, input)`), for passes.md | Ready for passes |

Tests: `tests/unit/attendance.test.ts` (weekdays, same week last year, the service nearest now, averages, high and low, months, the dashboard wording), `tests/integration/attendance.test.ts` (the Usher records and sees nothing else, corrections keep history, refusals, special meetings, Sunday school from class reports, a pass as the counter, the report's numbers, the dashboard line, services in Settings, both MCP tools), the permission matrix rows and the audit scenario, `tests/e2e/attendance.spec.ts` (a count on a 400px phone; the report). Screenshots: `docs/screenshots/attendance/`.

## Go live (prompts/go-live.md)

| # | Item | Status |
| --- | --- | --- |
| 1 | `demo` flag (default false) on every table the seed writes and on deposits, offerings, statements, tags, saved lists, reports, letters, documents, visit links and reports, follow-up notices and users; the seed sets it on everything it makes | Done |
| 2 | Migration 0032 marks an existing demo church by the seed's transaction time and fixtures, leaves anything made or changed by hand, writes a summary to the audit log | Done |
| 3 | Settings, Go live (`admin.settings`): dry run by kind and count; real records that touch demo ones, each with its outcome or a choice (keep the demo record, remove the real one, or move to a new household); mixed offerings, deposits and statement runs listed; nothing proceeds until every conflict has a choice | Done |
| 4 | Removal: typed short name, fresh backup first (stops if it fails), one transaction in dependency order, hard delete, stored files deleted after commit, demo users deleted (or closed when they did real work), one audit row with the counts and the backup's name; afterwards "Demo data removed" and nothing more | Done |
| 5 | Readiness checklist (green, amber, red, each linking to its fix): demo data, SEED_DEMO, two-factor, email, backups, storage, HTTPS, church details, users, import ("We're entering by hand"); dismissals audited; badge on Settings (Go live) | Done |

Tests: `tests/unit/goLive.test.ts` (the flagged tables and policies match the schema; the demo church's details), `tests/integration/go-live.test.ts` (the seed flags everything it makes; the migration marks the fixtures and nothing real; each kind of conflict; giving details hidden without giving.view; keep and remove choices; removal keeps every real row, takes a backup, deletes demo files, and finds nothing the second time; a demo account and a failed backup stop it; permissions, dismissals and the staff flag over HTTP), `tests/e2e/zz-go-live.spec.ts` (runs last: SEED_DEMO red, the short name required, no demo names on the dashboard and lists afterward). Screenshots: `docs/screenshots/go-live/`.

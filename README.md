# MannaScript

The church book, kept for your generations.

MannaScript is church management software for independent Baptist churches: the membership roll, salvation and baptism records, households and family links, a pictorial directory, and giving records by envelope number. It runs on your own computer or a small server with Docker, and your church's data never leaves it.

**Status:** the church book, access control, giving records, Servant Keeper import, backups, and counting offerings are in place. Year-end statements are next.

---

## What you need

- A computer that stays on: a small office PC, a mini PC, or a rented server (1 GB of memory is plenty).
- **Docker** installed on it. On Windows or a Mac, install *Docker Desktop* from docker.com. On Linux, install *Docker Engine* with the Compose plugin.
- A copy of this folder.

## Install

1. Open a terminal in this folder.
2. Copy the settings file:
   ```
   cp .env.example .env
   ```
   (On Windows without Git Bash: copy `.env.example` and name the copy `.env`.)
3. Open `.env` in a text editor and fill in every line marked **REQUIRED**:
   - `POSTGRES_PASSWORD` and `APP_DB_PASSWORD`: two different long random passwords. You never type these again; just make them up and keep the file safe.
   - `AUTH_SECRET`: another long random value (32 characters or more).
   - `ADMIN_EMAIL` and `ADMIN_PASSWORD`: the first administrator's sign-in.
   - `CHURCH_NAME`: your church's name.
   - `BASE_URL`: the address people will use, for example `http://localhost:3000` or `https://book.yourchurch.org`.

   A quick way to make random values: `openssl rand -base64 32`.
4. Start it:
   ```
   docker compose up -d --build
   ```
   The first start takes a few minutes. When it is ready, open the `BASE_URL` address in a browser and sign in with `ADMIN_EMAIL` and `ADMIN_PASSWORD`.
5. In **Administration → Settings**, fill in the church address, pastor and clerk (they print on letters and reports), choose who must use two-factor sign-in, and set up email if you have it. Then in **Administration → Users**, add a user for each person who will use MannaScript and give them a role.

### Want to look around first?

Put `SEED_DEMO=true` in `.env` before the first start. MannaScript then loads a made-up church (every name is obviously fictional) with one user per role, all with the password in `DEMO_PASSWORD`:
`admin@example.org`, `pastor@example.org`, `clerk@example.org`, `treasurer@example.org`, `counter@example.org`, `superintendent@example.org`, `teacher@example.org`, `deacon@example.org`, `visitation@example.org` (Visitation team), `usher@example.org` (Usher).
When you are ready for real records, set `SEED_DEMO=false` and restart, then open **Settings → Go live**: it removes exactly the demo church (after a dry run, a choice for every real record that touches a demo one, and a backup) and keeps anything real you already entered. Its checklist also says what else to set up before going live. To start over with nothing instead: `docker compose down -v` (this erases everything), set `SEED_DEMO=false`, and start again.

### Who can reach it

Out of the box the app answers only on the server itself (`http://localhost:3000`), and the database is never reachable from outside. To use it from other computers in the church building, set `APP_BIND=0.0.0.0` in `.env` on purpose.

### Secure web address (HTTPS)

If people will reach MannaScript over the internet, pick one of these. Either way, set `BASE_URL` to the https address: MannaScript then marks its cookies secure and tells browsers to use https for a year.

**Caddy on your own server.** Caddy gets a free certificate automatically.

1. Point your domain (for example `book.yourchurch.org`) at the server, and open ports 80 and 443.
2. In `.env`, set `DOMAIN=book.yourchurch.org`, `BASE_URL=https://book.yourchurch.org` and `TRUSTED_PROXY=caddy`.
3. Start with: `docker compose --profile tls up -d --build`

**Cloudflare Tunnel (no open ports).** The server makes an outgoing connection to Cloudflare; nothing listens on the internet.

1. In Cloudflare Zero Trust, create a tunnel, add a public hostname (for example `book.yourchurch.org`) whose service is `http://app:3000`, and copy the tunnel token.
2. In `.env`, set `CLOUDFLARE_TUNNEL_TOKEN=` (the token), `BASE_URL=https://book.yourchurch.org` and `TRUSTED_PROXY=cloudflare`.
3. Start with: `docker compose --profile tunnel up -d --build`

**Dokploy (or your own Traefik).** Dokploy's Traefik handles the certificate.

1. In Dokploy, give the `app` service a domain on container port `3000`. Dokploy puts the app on `dokploy-network`, next to its Traefik container (`dokploy-traefik`).
2. Set `BASE_URL=https://book.yourchurch.org` and `TRUSTED_PROXY=traefik`.
3. With your own Traefik, set `TRUSTED_PROXY_HOST` to its container name (or its IP, or the network in CIDR form, such as `10.0.1.0/24`).
4. The compose file (`docker-compose.dokploy.yml`) keeps three volumes: `photos` (`/data/photos`), `files` (`/data/files`, documents and kept letters) and `backups`. Documents and photos stay on the server (`FILES_STORAGE=local`) until you move them to R2 (docs/DEPLOY.md, "Documents and photos in R2"); put the `R2_*` settings in Dokploy's environment the same way as the others.

To check it: `docker exec <app container> getent hosts dokploy-traefik` should print an address. If it prints nothing, the app is not on Traefik's network and MannaScript falls back to the connection address (it logs a warning once).

`TRUSTED_PROXY` tells MannaScript where the visitor's real address comes from (used to slow down password guessing and in the audit log). It trusts that header only from the Caddy, cloudflared or Traefik container (`TRUSTED_PROXY_HOST`), so nobody can fake an address by sending it directly. Leave it at `none` when people connect straight to the app.

With `traefik` or `caddy`, MannaScript takes the last `X-Forwarded-For` entry, the address that connected to the proxy. If Cloudflare's proxy (the orange cloud) sits in front of Traefik, that address is a Cloudflare server, not the visitor; use a Cloudflare Tunnel (`TRUSTED_PROXY=cloudflare`) or DNS only (grey cloud) for MannaScript's hostname instead.

`docs/DEPLOY.md` walks through a whole internet-facing server, step by step.

### Health check

`/healthz` answers without signing in with `{ ok, db, lastBackupAgeHours, version }` and nothing about the church. Point an uptime monitor at it. Docker uses it too.

## Everyday use

- **Members**: everyone the church keeps a record of. Add people with **Add member**, then open their page and use **Record an event** for how they were received or dismissed ("by experience and baptism", "by letter", "by statement", "restored"; "dismissed by letter", "death", "exclusion", "at own request"). Membership status and the church roll come from these events.
- **Church roll**: the roll as of any date. **Reports** has the annual clerk's report (also as a PDF), birthdays and anniversaries, and giving by fund.
- **Directory**: households with photos, and the pictorial directory PDF. Photos are cropped in the browser and are only ever shown to signed-in users.
- **Giving**: giving units (households or individuals), envelope numbers by year, funds, and imported giving history. People without a giving role never see any of it.
- **Settings**: large type, two-factor sign-in, and a download of everything you can see.

Who can see what is set by roles: Administrator, Pastor, Clerk, Treasurer, Counter, Superintendent, Teacher, Deacon (read-only). An administrator can copy a role into a custom role and change it. Every change is written to an audit log that nobody can edit.

### Two-factor sign-in

Anyone can turn on two-factor sign-in in **Settings** (they need an authenticator app on their phone). An administrator decides who must use it in **Administration → Settings**: no one, everyone who can see giving, or everyone. It can also be required for one person in **Administration → Users**, which flags anyone who can see giving without it. New installs start by requiring it for everyone who can see giving (the demo church starts with each account deciding). If the address is public and the rule is "each account decides", administrators see a warning with a button to switch. Turn it on for your own account first; MannaScript will not let you choose a rule that would lock you out.

### Passkeys and Google sign-in

Both sit beside email and password; neither replaces it.

- **Passkeys.** Anyone can add a passkey in **Settings → My account → Ways to sign in** (their phone or computer asks for a fingerprint, face or PIN), then choose **Sign in with a passkey** with no password. A passkey sign-in counts as two-factor. If a phone is lost, an administrator removes that person's passkeys in **Settings → Users**.
- **Google.** Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env` (how to make them: `docs/DEPLOY.md`). **Sign in with Google** then appears. It only works for people who already have a MannaScript account with the same email; nobody can sign up with it. People who must use two-factor still enter their authenticator code after Google. Disconnecting Google (the person in My account, or an administrator in Users) turns it off for that account until the person connects it again.

MannaScript never lets anyone remove the last way a person can sign in.

### Forgotten passwords

In **Administration → Users**, choose **Password link** next to the person. Give them the link (it works once, for 48 hours). If email is set up, the link is also emailed.

### Email

In **Administration → Settings → Email**, enter your outgoing mail server details (ask whoever runs your church email), then use **Send test**. Without email, MannaScript still works: password links are shown to the administrator to pass on.

## Import from Servant Keeper or a spreadsheet

1. In Servant Keeper (or any program), export your people and families to a **CSV** file. Export giving history to a separate CSV file.
2. In MannaScript, open **Import**.
3. Choose what the file holds (*People and households* or *Giving history*) and where it came from (*Servant Keeper*, or *Another program*).
4. Choose the file. MannaScript shows each column and guesses what it holds; correct any that are wrong, or set them to *Skip*.
5. Press **Preview**. Nothing is saved yet. You see how many people, households, events and gifts will be added or changed, and any rows with problems, by line number.
6. Press **Import**. Importing the same file again does not create duplicates, so you can fix problem rows and import again.

Import people first, then giving. Importing envelope numbers with people needs someone with both a member-editing role and a giving role.

> The Servant Keeper column names in `import-presets/` have **not yet been checked against a real Servant Keeper export**. If a column is not recognized, match it by hand on the import screen. See `docs/OPEN-ITEMS.md`.

## Backups

- A backup runs **every night at 2 AM** (change with `BACKUP_CRON`) and is kept for **30 days** (`BACKUP_RETENTION_DAYS`). Each backup holds the whole database and every photo, and is stored in the `backups` Docker volume.
- **Administration → Backups** lists them and has **Back up now**.
- **Off-site copy (recommended):** fill in the `S3_...` lines in `.env` with a Backblaze B2, Cloudflare R2 or other S3-compatible bucket, and set `BACKUP_AGE_RECIPIENT` to an [age](https://age-encryption.org) public key. Every backup is then encrypted to that key and copied there. Without the key MannaScript refuses to upload (the church book never leaves unencrypted) and Settings → Backups says what to set. Make the key pair on your own computer, not the server: `age-keygen -o mannascript-backup-key.txt` prints the public key (`age1...`) for `.env`; keep the key file itself offline, in two places (for example a USB stick in the church safe and a password manager).
- **Settings → Backups** shows the last off-site copy, its size and whether it was encrypted. If the last good copy is more than 2 days old, it shows a warning (and a mark on the menu), and administrators get an email once a day until it is fixed, if email is set up.
- To copy backups off the machine by hand:
  ```
  docker compose cp app:/backups ./backups-copy
  ```

## Restore

1. Open **Administration → Backups**.
2. Choose **Restore** next to the backup you want, and type its name to confirm.
3. MannaScript first makes a safety backup of the current data, then puts back everything from the chosen backup. Everyone is signed out. The audit log keeps its record of what happened in between.

**Restoring an encrypted off-site copy** (the server is gone, or for the quarterly drill): set up a fresh MannaScript folder with the same `.env` (S3 settings, passwords), bring the private key file on a USB stick, and run:
```
scripts/restore-offsite.sh /media/usb/mannascript-backup-key.txt latest
```
It starts the database, downloads the newest copy (or the one you name), decrypts it in a one-off container with the key mounted read-only, puts back the database and photos, runs migrations and starts MannaScript. The key is never copied onto the server; take the stick away afterwards.

**Restoring onto a new computer from local copies** (after a disk failure, for example): install MannaScript there as above, copy your backup files into its backups volume, then restore from the admin screen:
```
docker compose cp ./backups-copy/. app:/backups/
```

## Export everything

**Settings → Download export** (or **Reports → Export**) gives a zip with one CSV file per table and all photos. What is in the zip depends on your role. Pastoral notes are never exported. The church can always leave with its data.

## Upgrade

```
git pull
docker compose up -d --build
```
Database changes are applied automatically on start. Take a backup first (**Back up now**) if you like a safety net.

## Stop and start

- Stop: `docker compose down` (your data stays in Docker volumes).
- Start again: `docker compose up -d`.
- See what is happening: `docker compose logs -f app`.

---

## For developers

- Stack: TypeScript, SvelteKit 3 (adapter-node) serving the pages and a REST API under `/api/v1`, PostgreSQL 17 with Drizzle and versioned migrations, Better Auth with TOTP, pg-boss for jobs, sharp for photos, Typst for PDFs, Vitest and Playwright, pnpm.
- Docs: `docs/PRD.md` (requirements), `docs/PLAN.md`, `docs/PROGRESS.md`, `docs/DECISIONS.md`, `docs/OPEN-ITEMS.md`.
- Every permission is enforced in the services under `src/lib/server/services`, which both pages and API routes call. The access matrix is data in `src/lib/permissions.ts`.
- The app connects to Postgres as a limited user that cannot alter tables or change the audit log. Migrations run separately as the owner (`scripts/migrate.mjs`, the `migrate` service).

### Tests

Everything runs in Linux containers next to a throwaway Postgres 17; you need only Docker. The containers stay up between runs, so a second run starts in seconds; each run copies in only the files that changed.

```
scripts/test.sh               # type check, unit, integration and end-to-end tests
scripts/test.sh integration   # one group: unit | integration | e2e | check
scripts/test.sh integration tests/integration/groups.test.ts   # one file
scripts/test.sh stop          # stops the test containers
scripts/smoke.sh              # builds the real stack on clean volumes, signs in, loads members, shuts down
```

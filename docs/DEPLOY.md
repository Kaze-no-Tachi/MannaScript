# Deploying MannaScript on a VPS behind Cloudflare

A step-by-step runbook from an empty server to a working church instance on the open internet. It does not depend on the hosting provider. The example is a 2 vCPU, 4 GB RAM Ubuntu 24.04 LTS server; one church needs no more.

The shape of it:

- The server has **no inbound ports open**. A Cloudflare Tunnel (`cloudflared`, in the compose stack) makes an outgoing connection to Cloudflare, and Cloudflare sends `https://book.<church-domain>` to the app through it.
- MannaScript does its own sign-in (password, passkeys, optional Google, two-factor). Cloudflare Access protects **SSH and admin tools only**, never the app.
- Backups are made every night, encrypted on the server with a public key, and copied to R2 or B2. The private key lives offline.

> **On Dokploy instead?** Dokploy brings its own Traefik, so skip the tunnel profile: give the `app` service a domain on port 3000 in Dokploy and set `TRUSTED_PROXY=traefik` (it trusts the `dokploy-traefik` container; see "Dokploy (or your own Traefik)" in the README). Keep Cloudflare's proxy off (DNS only) for MannaScript's hostname, or MannaScript sees Cloudflare's addresses instead of visitors'.

Throughout, replace `book.example-church.org` with the church's address and `example-church.org` with its domain.

> **What was checked, and what was not.** The scripts this runbook uses were run on Docker while writing it: `scripts/drill-offsite-restore.sh` makes a real encrypted backup, sends it to an S3 stand-in, deletes the stack's volumes and restores with `scripts/restore-offsite.sh` (same people count after); `scripts/drill-update-rollback.sh` runs `deploy/update.sh` and `deploy/rollback.sh` on a scratch clone (new image, healthy, then the old image and the pre-update data). `docker compose config` was checked with and without the tunnel profile. The cloud-init file was checked for YAML syntax only. The steps in the Cloudflare and Google consoles, and a full walk-through on a fresh VM, still have to be done by hand (see docs/PROGRESS.md).

---

## 1. The server

### 1a. Create it with cloud-init (recommended)

1. On your laptop, make an SSH key if you don't have one: `ssh-keygen -t ed25519`.
2. Open `deploy/cloud-init.yaml`, put your **public** key (`~/.ssh/id_ed25519.pub`) in place of `ssh-ed25519 AAAA_REPLACE...`, and set `timezone` to the church's.
3. Create the server (Ubuntu 24.04 LTS, 2 vCPU, 4 GB) and paste the file as **user data** (often under "Advanced" or "Cloud-init").
4. Wait about five minutes. cloud-init makes the `church` user (SSH key only, sudo, docker), turns off password and root SSH login, enables automatic security updates, adds 2 GB swap, sets the time zone, installs Docker and the compose plugin, and turns on the firewall with **every inbound port closed**.

Because the firewall is closed, plain SSH from outside does not work after this. Until step 2c is done, reach the server through your provider's **web console**. If you prefer a gentler start, add `- ufw allow OpenSSH` before `ufw --force enable` in the file, and remove it with `sudo ufw delete allow OpenSSH` once SSH through the tunnel works.

### 1b. Or by hand

As root on a fresh server:

```bash
adduser --disabled-password --gecos "" church
usermod -aG sudo church
install -d -m 700 -o church -g church /home/church/.ssh
echo "ssh-ed25519 AAAA... you@laptop" > /home/church/.ssh/authorized_keys
chown church:church /home/church/.ssh/authorized_keys && chmod 600 /home/church/.ssh/authorized_keys
echo "church ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/church

printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin no\n' > /etc/ssh/sshd_config.d/10-mannascript.conf
systemctl restart ssh

apt-get update && apt-get -y upgrade
apt-get install -y unattended-upgrades ufw curl ca-certificates git
dpkg-reconfigure -f noninteractive unattended-upgrades

fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab

timedatectl set-timezone America/Chicago

curl -fsSL https://get.docker.com | sh
usermod -aG docker church

ufw default deny incoming && ufw default allow outgoing
ufw allow OpenSSH        # remove after step 2c: sudo ufw delete allow OpenSSH
ufw --force enable
```

A note on Docker and ufw: Docker writes its own firewall rules for published ports and goes around ufw. MannaScript publishes its port on `127.0.0.1` only (`APP_BIND`), and Postgres not at all, so nothing is reachable from outside even so. Do not set `APP_BIND=0.0.0.0` on a VPS.

### 1c. Get MannaScript

As `church`:

```bash
cd /opt/mannascript            # made by cloud-init; otherwise: sudo install -d -o church -g church /opt/mannascript
git clone https://github.com/Kaze-no-Tachi/MannaScript.git .
git checkout <release tag>     # pin a release, for example v2026.12.18
cp deploy/.env.production .env
chmod 600 .env
```

Fill in `.env` as you go through the next steps. Random values: `openssl rand -base64 36 | tr -d '/+=' | head -c 40`.

---

## 2. Cloudflare

You need the church's domain on Cloudflare (Cloudflare as its DNS). A free plan is enough for everything here except the WAF rate-limit rule's limits (the free plan includes one rate-limiting rule, which is all this needs).

### 2a. The tunnel to MannaScript

1. Cloudflare dashboard → **Zero Trust** → **Networks** → **Tunnels** → **Create a tunnel** → **Cloudflared**. Name it after the church.
2. On the install page, choose **Docker**, and copy only the token (the long string after `--token`). Put it in `.env` as `CLOUDFLARE_TUNNEL_TOKEN`.
3. **Public hostname**: subdomain `book`, domain `example-church.org`, service type **HTTP**, URL **`app:3000`**. (`app` is the MannaScript container's name on the compose network.)
4. In `.env`: `BASE_URL=https://book.example-church.org` and `TRUSTED_PROXY=cloudflare`.

### 2b. Start MannaScript

```bash
docker compose --profile tunnel up -d --build
docker compose ps                         # app, db and cloudflared running; migrate exited (0)
curl -fsS http://127.0.0.1:3000/healthz    # {"ok":true,"db":true,...}
```

Open `https://book.example-church.org` and sign in as `ADMIN_EMAIL`. Then **remove `ADMIN_PASSWORD` from `.env`** (it is used only on the first start).

In Settings → Church details, check the two-factor rule: new installs start with "everyone who can see giving". If it says "each account decides", a warning card offers to switch; take it.

### 2c. SSH through the tunnel, behind Cloudflare Access

1. Zero Trust → **Settings** → **Authentication** → **Login methods** → **Add new** → **Google**. Follow the on-screen steps (they create an OAuth client in Google Cloud for Cloudflare; this is separate from MannaScript's own Google sign-in in step 4).
2. In the same tunnel, add a second public hostname: `ssh.example-church.org`, service type **SSH**, URL **`172.17.0.1:22`**. cloudflared runs in a container, and `172.17.0.1` is the Docker host as containers see it on Linux; sshd listens there by default. Let the Docker networks (and only them) reach SSH through the firewall:
   ```bash
   sudo ufw allow from 172.16.0.0/12 to any port 22 proto tcp
   ```
   From the internet, port 22 stays closed: only the tunnel reaches it.
3. Zero Trust → **Access** → **Applications** → **Add an application** → **Self-hosted**: domain `ssh.example-church.org`; policy **Allow**, rule **Emails** with the named people who may administer the server (for example the pastor and the volunteer who runs it). Turn on **Browser rendering: SSH** if you want SSH in a browser tab.
4. From a laptop: install `cloudflared`, then add to `~/.ssh/config`:
   ```
   Host ssh.example-church.org
     User church
     ProxyCommand cloudflared access ssh --hostname %h
   ```
   `ssh ssh.example-church.org` opens a browser to sign in with Google, then connects.
5. Once this works, close the provider-console fallback: `sudo ufw delete allow OpenSSH` (if you added it).

Protect any other admin tool the same way (one Access application per hostname, the same email allow list). Do **not** put Access in front of `book.example-church.org`: members of the church office sign in to MannaScript itself.

### 2d. A rate limit on sign-in

Cloudflare dashboard (the domain, not Zero Trust) → **Security** → **WAF** → **Rate limiting rules** → **Create rule**:

- **If** URI Path equals `/sign-in` **and** Request Method equals `POST`, **and** hostname equals `book.example-church.org`;
- **Rate**: 10 requests per 1 minute, counted by IP;
- **Then**: Block for 10 minutes.

Also turn on **Always Use HTTPS** (SSL/TLS → Edge Certificates) and set SSL/TLS mode to **Full**. MannaScript has its own sign-in throttling too (per email and per IP, using the real IP from `TRUSTED_PROXY`); this rule stops floods before they reach the server.

---

## 3. Email

Many VPS providers block port 25. Use a transactional email provider on **port 587** (for example Postmark, Amazon SES, Mailgun, SMTP2GO or Brevo), with a sending address on the church's domain, such as `office@example-church.org`.

1. In the provider, add the domain and copy the DNS records it gives you into Cloudflare DNS (DNS only, grey cloud):
   - **SPF**: a TXT record on the domain, for example `v=spf1 include:<provider's spf domain> ~all`. Only one SPF record per domain: if one exists (for the church's normal email), add the `include:` to it.
   - **DKIM**: one or more TXT or CNAME records the provider names (for example `pm._domainkey`, `s1._domainkey`).
   - **DMARC**: a TXT record at `_dmarc.example-church.org`, starting with `v=DMARC1; p=none; rua=mailto:office@example-church.org`. After a few weeks of clean reports, change `p=none` to `p=quarantine`.
   - Some providers also want a return-path CNAME.
2. In `.env`: `SMTP_HOST`, `SMTP_PORT=587`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM=MannaScript <office@example-church.org>`, `SMTP_SECURE=false`. Or enter the same in Settings → Church details → Email.
3. `docker compose --profile tunnel up -d`, then Settings → Church details → Email → **Send a test email**.

---

## 4. Sign in with Google (optional)

1. https://console.cloud.google.com → create a project ("Example Baptist MannaScript").
2. **APIs and Services** → **OAuth consent screen** (Google Auth Platform):
   - **Audience**: **Internal** if the church uses Google Workspace and everyone signs in with a church account; otherwise **External**.
   - App name "MannaScript", support email the church office, the church's website and privacy page if it has them.
   - **Data access (scopes)**: only `openid`, `.../auth/userinfo.email` and `.../auth/userinfo.profile`. Nothing else.
   - For External: publish the app (**In production**). With only these basic scopes Google does not require verification.
3. **Credentials** → **Create credentials** → **OAuth client ID** → **Web application**:
   - Authorized JavaScript origin: `https://book.example-church.org`
   - Authorized redirect URI: `https://book.example-church.org/auth/google/callback`
4. Put the client ID and secret in `.env` (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`) and restart: `docker compose --profile tunnel up -d`.

"Sign in with Google" now appears on the sign-in page. It works only for people who already have a MannaScript account with the same email; nobody can sign up with it, and two-factor rules still apply.

---

## 5. Backups

### 5a. The bucket

- **Cloudflare R2**: R2 → **Create bucket** (`example-church-backups`). **Settings** → **Object lifecycle rules** → delete objects after **30 days**, with the prefix set to `mannascript/mannascript-` (your `S3_PREFIX` followed by `mannascript-`), so the rule only removes old backup archives. With documents in R2 (5d) their encrypted copies sit under `mannascript/files/`, and MannaScript removes those itself. **Manage R2 API tokens** → create a token with **Object Read & Write** on that bucket only. In `.env`: `S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com`, `S3_REGION=auto`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`.
- **Backblaze B2**: create a private bucket; **Lifecycle settings** → keep only the last version, and "delete prior versions after 30 days" (or a custom rule to hide and delete after 30 days, scoped to the `mannascript/mannascript-` prefix like the R2 rule). **Application keys** → a key for that bucket only. `S3_ENDPOINT=https://s3.<region>.backblazeb2.com`, `S3_REGION=<region>`.

### 5b. The encryption key pair (on a laptop, never the server)

```bash
# On a laptop, with age installed (https://age-encryption.org): brew install age, apt install age, or the release binary
age-keygen -o mannascript-backup-key.txt
# prints: Public key: age1....
```

- Put the **public** key (`age1...`) in the server's `.env` as `BACKUP_AGE_RECIPIENT`.
- Store `mannascript-backup-key.txt` **offline, in two places**: for example a USB stick in the church safe, and a printed copy or a password-manager entry held by a second trusted person. Delete it from the laptop afterwards.
- Without the private key the off-site backups cannot be opened by anyone, including you.

Restart (`docker compose --profile tunnel up -d`), then Settings → Backups → **Back up now**. The page should show the last off-site copy, its size, and "Encrypted: Yes (age)".

If `BACKUP_AGE_RECIPIENT` is missing, MannaScript refuses to upload and the Backups page says so. If the last good off-site copy is more than two days old, the page warns, the menu shows a mark, and administrators get an email once a day.

### 5c. Documents and photos on the server (the default)

With `FILES_STORAGE=local` documents and kept letters are on the `files` volume (`/data/files`) and photos on the `photos` volume (`/data/photos`). Every backup has three parts: the database (`.dump`), the photos (`-photos.tar.gz`) and the documents (`-files.tar.gz`), and all three are encrypted and copied off-site. Settings → **Storage** shows how much space each uses and warns when the disk passes 80%.

### 5d. Documents and photos in R2

R2 keeps the files off the server's disk and costs nothing up to 10 GB (Settings → Storage shows the estimate). It is a second bucket, separate from the backup bucket.

1. R2 → **Create bucket** `mannascript-files`. Leave public access off and add no custom domain: MannaScript streams every file itself after checking who is asking, and logs each open.
2. **Manage R2 API tokens** → **Create API token** → permission **Object Read & Write**, applied to the `mannascript-files` bucket only. Copy the Access Key ID and Secret Access Key. Your account ID is on the R2 overview page.
3. In `.env` (or Dokploy's environment): `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and `R2_FILES_BUCKET=mannascript-files`. Leave `FILES_STORAGE=local` for now and restart.
4. Copy what is on the server into R2: `docker compose exec app pnpm files:migrate`. It uploads every photo and document, reads each back, checks its SHA-256 and reports; running it again skips what is already there. Add `--dry-run` to see the list first.
5. Set `FILES_STORAGE=r2` and restart. Open a person with a photo to check.

R2 has no undo, so with the off-site backup set up (5a and 5b) each nightly backup also copies new and changed documents and photos, encrypted, to the backup bucket under `files/`. A copy is removed 30 days after its file left R2. Settings → Backups shows the last copy and how many files it holds. The photos volume stays: it also holds the church logo and letter signatures, and nothing removes the old photos from it.

---

## 6. Monitoring

- **Uptime**: an outside monitor (UptimeRobot, Better Stack, Healthchecks.io or similar) on `https://book.example-church.org/healthz` every **5 minutes**, alert by email to the church office and the volunteer. A healthy answer is HTTP 200 with `"ok":true`. `/healthz` needs no sign-in and shows nothing about the church; it is limited to 60 requests a minute.
- Optionally alert when `lastBackupAgeHours` in the answer goes above 30 (many monitors can check a JSON value).
- **Backups**: the daily email from step 5 covers off-site copies.
- Docker restarts the app on its own if `/healthz` fails repeatedly (the image's HEALTHCHECK plus `restart: unless-stopped`).

---

## 7. Updates

Pin everything: the MannaScript image name follows the release tag (`MANNASCRIPT_IMAGE=mannascript:2026.12.18`), `CLOUDFLARED_IMAGE` is pinned, and Postgres stays on 17.

To update to a new release:

```bash
cd /opt/mannascript
deploy/update.sh v2027.1.0
```

It takes a backup (database and photos), checks out the tag, builds it as `mannascript:2027.1.0`, restarts, and waits for `/healthz`. It remembers what it replaced.

**One-command rollback**, if something is wrong:

```bash
deploy/rollback.sh
```

It puts back the previous image and code and the database and photos from the backup taken just before the update. Anything entered after the update is lost, so decide quickly.

To move `cloudflared`: change `CLOUDFLARED_IMAGE` in `.env` to the new tag (see https://github.com/cloudflare/cloudflared/releases), then `docker compose --profile tunnel up -d cloudflared`.

Ubuntu security updates install themselves. Reboot when `/var/run/reboot-required` exists (`sudo reboot`; everything comes back on its own).

---

## 8. The quarterly restore drill

Once a quarter, prove the off-site backups can be opened and restored. Do it on a laptop or a throwaway VM with Docker, never on the live server.

1. On the drill machine: `git clone` MannaScript at the same release, copy the server's `.env` (S3 settings and passwords), and change `BASE_URL` to `http://localhost:3000`, `TRUSTED_PROXY=none`, `BACKUP_ENABLED=false`, and remove `CLOUDFLARE_TUNNEL_TOKEN` and the Google and SMTP settings so the copy cannot send email or take traffic.
2. Bring the key from the safe on its USB stick, then:
   ```bash
   scripts/restore-offsite.sh /media/usb/mannascript-backup-key.txt latest
   ```
3. Open `http://localhost:3000` and work through the checklist.
4. `docker compose down -v` on the drill machine, take the USB stick back, and record the drill.

Checklist:

- [ ] The restore finished and `/healthz` answers `"ok":true`.
- [ ] The backup used is from the last 24 hours (its name has the date).
- [ ] Members: the count on the Members page matches the live system (allowing for today's changes).
- [ ] Open three people you know: name, household, address, photo and church book events are right.
- [ ] Giving: one giving unit's total for last year matches the live system (signed in with a giving role).
- [ ] A statement or the directory PDF renders.
- [ ] Settings → Audit log shows entries up to the backup time.
- [ ] The key went back into the safe; nothing was left on the drill machine.

`scripts/drill-offsite-restore.sh` runs the same restore end to end with an S3 stand-in, for developers checking the scripts themselves.

---

## 9. Hosting several churches later

Not built now; the shape it would take: one compose project per church (`docker compose -p church-a`, its own folder and `.env`), each with its own database, volumes, backups bucket or prefix, and age key; each its own subdomain as another public hostname on the same tunnel (or its own tunnel), pointing at that project's `app` container. Size the server for about 1 GB of RAM per church.

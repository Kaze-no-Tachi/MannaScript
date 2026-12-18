# Prompt: internet-ready deployment, Google sign-in and passkeys

Read CLAUDE.md first. The hosting decision changed: Maranatha will run on a VPS behind Cloudflare, not on a server in the church building. Self-hosting stays supported for other churches; nothing here may break a plain `docker compose up` on a church's own machine.

This prompt doesn't depend on the UI work, but run it after `prompts/navigation.md` so new settings land under Settings. Work in parts, commit after each, and add a "Deployment" table to docs/PROGRESS.md.

## Part 1: safe behind a proxy, on the open internet

1. **The real client IP.** Sign-in throttling and the audit log use the client IP. Behind Cloudflare and a tunnel, every request arrives from the tunnel, so all users would share one IP and lock each other out.
   - Add `TRUSTED_PROXY` = `none` (default), `caddy` or `cloudflare`.
   - With `cloudflare`, take the IP from `CF-Connecting-IP`, and only when the request came from the cloudflared container on the internal Docker network. With `caddy`, take it from `X-Forwarded-For` as set by Caddy. Otherwise use the socket address.
   - Test that a client can't fake its IP by sending these headers directly.
2. **Ports.** Publish the app port on `127.0.0.1` only by default (`APP_BIND`, default `127.0.0.1`). A church that wants it on its network sets `0.0.0.0` on purpose. Postgres is never published.
3. **A tunnel profile.** Add a `cloudflared` service under a `tunnel` profile, using `CLOUDFLARE_TUNNEL_TOKEN`, that sends traffic to `app:3000` over the internal network. Keep the existing `tls` profile (Caddy) for churches not on Cloudflare. Document both in the README.
4. **Headers and cookies.** When `BASE_URL` is https:
   - send HSTS (one year, no preload by default);
   - mark cookies `Secure`;
   - check the CSP still holds with every page in use;
   - send `X-Content-Type-Options`, `Referrer-Policy: same-origin` and `Permissions-Policy` (camera allowed only where photo capture needs it).
5. **The two-factor default.**
   - New installs default to `giving_roles`. Existing installs keep their saved setting.
   - When `BASE_URL` is a public https address and the policy is `per_account`, administrators see a warning card on the dashboard and in Settings › Church details explaining the risk, with a button to switch.
6. **A health check.**
   - `GET /healthz` returns 200 with `{ ok, db, lastBackupAgeHours, version }`. It needs no sign-in and returns no church or person data.
   - Rate-limit it.
   - Add a Docker `HEALTHCHECK` that uses it.

## Part 2: Google sign-in and passkeys

Both are optional and sit beside email and password, never replacing them.

1. **Google** (Better Auth social provider).
   - It turns on only when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set.
   - **No sign-up:** Google sign-in succeeds only when Google's verified email matches an existing, active MannaScript user. Anyone else sees "This Google account isn't set up for MannaScript. Ask your church office." and gets an audit row (email only).
   - Users can connect and disconnect Google under Settings › My account. Administrators can see which users have it connected and can disconnect it for a user.
   - The church two-factor policy still applies. If a user's role requires two-factor, they enter their authenticator code after Google, unless they use a passkey (below).
   - Idle timeouts, role checks and auditing are unchanged. Record the sign-in method in the audit row.
   - Show "Sign in with Google" on the sign-in page only when it's configured.
2. **Passkeys** (Better Auth passkey plugin).
   - Users add passkeys under Settings › My account (name each one, see when it was last used, remove it). They can sign in with a passkey and no password.
   - Require user verification (fingerprint, face or device PIN). A passkey sign-in with user verification satisfies the two-factor policy.
   - Removing a user's last way to sign in isn't allowed.
   - Administrators can remove a user's passkeys (for a lost phone) from the user's page, with an audit row.
3. Update the sign-in page and the "My account" section in the restyled look. The permission matrix and the existing sign-in tests must pass. Add tests:
   - Google for an unknown email is refused;
   - Google for a known email then still asks for the authenticator code under `giving_roles`;
   - a passkey satisfies two-factor;
   - an admin disconnecting a user's Google or passkeys writes an audit row.

   Use mocks for Google and a virtual authenticator in Playwright for passkeys.

## Part 3: encrypted off-site backups

1. Encrypt off-site copies with age (`BACKUP_AGE_RECIPIENT`, a public key). When an off-site target is set and no recipient is configured, refuse to upload, and show an error on Settings › Backups that says what to set. Local copies on the backup volume can stay as they are.
2. Write the restore steps for an encrypted backup into the README, with the private key kept off the server. Add a script, `scripts/restore-offsite.sh`, that downloads, decrypts and restores into a fresh stack.
3. Settings › Backups shows the last off-site copy time, its size, and whether it was encrypted. If the last good copy is more than 2 days old, show the warning (it also feeds the menu badge from `prompts/navigation.md`) and email administrators once a day while that lasts, if email is configured.

## Part 4: the VPS runbook

Write `docs/DEPLOY.md`, a step-by-step runbook someone could follow from an empty VPS to a working church instance. It doesn't depend on the provider; use a 2 vCPU, 4 GB Ubuntu 24.04 LTS server as the example. Cover:

1. **Server:** a non-root user, SSH by key only, no inbound ports open in the firewall (ufw) when using the tunnel, unattended security upgrades, swap, time zone, Docker and the compose plugin.
2. **Cloudflare:**
   - the church's domain or subdomain, and a tunnel to `app:3000`;
   - **Cloudflare Access (Zero Trust)** with Google as the identity provider and an allow list of named emails, protecting SSH through the tunnel (browser-rendered or `cloudflared access ssh`) and any admin tools. Access does **not** sit in front of the MannaScript app itself; the app handles its own sign-in;
   - a WAF rate-limit rule on `/sign-in`.
3. **Email:** a transactional provider over port 587 (many VPS hosts block port 25), with the SPF, DKIM and DMARC records listed.
4. **Google sign-in:** creating the OAuth client in Google Cloud, the redirect URL, and which consent-screen settings to use (internal or external, scopes email and profile only).
5. **Backups:** an R2 or B2 bucket with a lifecycle rule (keep 30 days), an age key pair made on a laptop, only the public key on the server, and the private key stored offline in two places.
6. **Monitoring:** an outside uptime check on `/healthz` every 5 minutes with an email alert, plus the backup-age email from Part 3.
7. **Updates:** pin image tags, take a backup before each update, then pull, restart and check `/healthz`. Include a one-command rollback.
8. **A quarterly restore drill:** restore the latest off-site backup into a throwaway stack and spot-check a few records. Include a checklist.
9. **Hosting several churches later:** one compose project per church, each with its own database, volumes, subdomain and tunnel route. Note it only; don't build it now.

Also add a `deploy/` folder with an example `.env.production` (no secrets, comments for each variable) and a `cloud-init.yaml` that does the server steps in item 1.

## Done means

All four parts committed and tests green. `docker compose up` still works locally with no Cloudflare or Google settings. DEPLOY.md has been walked through on a throwaway VM, with commands that actually ran. Note in PROGRESS.md anything that has to be done by hand in the Cloudflare or Google consoles.

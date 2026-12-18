# Open items

Things that still need Jeremy, or that were worked around.

- [x] **Servant Keeper export.** Closed by Jeremy: the CSV mapping is good enough. Unrecognized columns are matched by hand on the import screen.
- [x] **Two-factor policy.** Closed by Jeremy: it is an administrator setting (Administration → Settings), with per-account requirement and self-service on top.
- [ ] **Off-site backup target not tested against a real bucket.** S3-compatible upload is built (AWS SDK, path-style for custom endpoints) but no Backblaze B2 or Cloudflare R2 credentials were available. Try it once with real credentials.
- [ ] **Email.** Now set up in Administration → Settings with a test-email button (Jeremy). Not yet tried against a real mail server; use the test button once with the church's real SMTP details.
- [ ] **Publish the image (later, per Jeremy).** Upgrades are `git pull && docker compose up -d --build` today. The PRD's `docker compose pull` needs the image published to a registry (GitHub Container Registry, for example) and `MANNASCRIPT_IMAGE` set.
- [ ] **REST API sign-in for a future PWA or mobile app.** Sign-in currently happens through the web pages only (cookie session); the REST API works for signed-in browsers. A token sign-in endpoint is left for when a mobile app is scheduled.
- [ ] **Bulk envelope assignment for a new year** (PRD: "bulk-assign or import the new year's numbers") works through the people import's envelope column today; a dedicated screen can come with phase 2 batch entry.
- [ ] **Quid pro quo thresholds for 2026.** The low-cost article figure ($13.90) is confirmed (RSM's summary of Rev. Proc. 2025-32). Still confirm the minimum payment ($69.50) and the benefit cap ($139.00) against the IRS text of Rev. Proc. 2025-32 (the revised version posted October 17, 2025), and add each new year's figures to `src/lib/givingRules.ts` when the Rev. Proc. comes out.

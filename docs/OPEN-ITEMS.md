# Open items

Things that still need Jeremy, or that were worked around.

- [ ] **Servant Keeper export (blocking for Maranatha).** The Servant Keeper import presets (`import-presets/servant-keeper-people.json` and `servant-keeper-giving.json`) use column names we guessed, matching our own made-up files in `fixtures/`. Get Maranatha's real export (members, families, giving) and the Servant Keeper version, then correct the two preset files. Any column can also be matched by hand on the import screen in the meantime.
- [ ] **Two-factor policy.** Per your decision, two-factor is now chosen per account instead of required for giving roles. The PRD still says it is required for any role that can see giving; update the PRD, or decide whether the church should require it for the Treasurer, Pastor and Counter accounts (Administration → Users → "Require two-factor sign-in").
- [ ] **Off-site backup target not tested against a real bucket.** S3-compatible upload is built (AWS SDK, path-style for custom endpoints) but no Backblaze B2 or Cloudflare R2 credentials were available. Try it once with real credentials.
- [ ] **SMTP not tested against a real mail server.** Without SMTP, reset links are shown to the administrator, which is tested.
- [ ] **Publish the image.** Upgrades are `git pull && docker compose up -d --build` today. The PRD's `docker compose pull` needs the image published to a registry (GitHub Container Registry, for example) and `MANNASCRIPT_IMAGE` set.
- [ ] **REST API sign-in for a future PWA or mobile app.** Sign-in currently happens through the web pages only (cookie session); the REST API works for signed-in browsers. A token sign-in endpoint is left for when a mobile app is scheduled.
- [ ] **Bulk envelope assignment for a new year** (PRD: "bulk-assign or import the new year's numbers") works through the people import's envelope column today; a dedicated screen can come with phase 2 batch entry.

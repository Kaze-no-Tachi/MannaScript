# Passes: ushers and teachers without a sign-in

Ushers and teachers record attendance and class reports without a username, password or two-factor. Each person signs in a phone once with a link sent to the email on their church record; after that the phone is their **pass**. It only does their one job, works only during service times, can be revoked, and puts their name on every change. Run right after sunday-school.md (it uses the count form and My class from that prompt). Reuse the visit-link code (token hashing, `/v/` rate limiting, headers) rather than building a second system. No em dashes in any UI text.

## What a pass is

- A pass is **a phone (or tablet) that has been signed in once by email** for one person in the church book. That person needs no user account.
- **What it can do comes from the person's jobs, not from the pass:**
  - **Usher:** a new "Usher" switch on the person's page (next to Visitation worker, saves on click, audited, `admin.users` or `attendance.record` with `admin.users`). An usher can use the attendance count form, nothing else.
  - **Teacher:** being a teacher, helper or current substitute of a Sunday school class (from sunday-school.md) gives My class for that class only. Someone who teaches two classes sees both.
  - Take the job away and the pass loses it on the next request; nothing to reissue.
- Data: `pass_device` (person, device token hash, label such as "iPhone, Safari", created, last used, last IP, revoked by and when, expires at: one year from last use) and `pass_login` (person, token hash, expires at, used at, requesting IP). Only SHA-256 hashes of tokens are stored.
- A pass gives **no** access to anything else in MannaScript.

## Getting it onto a phone (one time, by email)

- The person goes to `/pass` (a short address the church can put on a card in the teacher's room and at the back table, or scan from a QR poster).
- They type their email and tap "Send me a link".
- **Who gets a link:** only a living, non-deleted member or attender whose email on file matches (case-insensitive) **and** who currently holds at least one job above. Everyone else gets nothing sent.
- **The page always says the same thing,** whatever was typed: "If that email belongs to an usher or teacher here, a link is on its way. It works for 15 minutes." So nobody can use the form to find out who is in the church book.
- **The link** (`/pass/in/<token>`) is random, single use, and expires in 15 minutes. It must be opened in the browser that will be used; opening it:
  1. Shows "Set up this phone for [Name]? Anything entered here is recorded under your name." and one button, "Use this phone".
  2. Sets a long-lived, httpOnly, Secure, SameSite=Lax cookie holding a **device token** (stored hashed), marks the link used, and redirects to `/pass` with no token in the URL.
  3. Offers "Add to home screen" steps for iPhone and Android.
- After that the person just opens the page from their home screen. When a device token expires or is revoked, they ask for a new link the same way.
- **Rate limits:** at most 3 link emails per email address per hour and 10 per IP per hour; extra requests get the same message and send nothing.
- **Email:** sent through the church's existing outgoing email settings. If email isn't configured, `/pass` says "Ask the church office to set up your phone" and the next item is the only way in.
- **No email on file:** an administrator can open the person's page and choose "Set up a phone in person": it shows a one-time QR code (same 15-minute single-use link) to scan right there. Audited as made by that administrator.
- **Device limit:** 2 active devices per person. Setting up a third revokes the oldest and emails the person "Your pass was set up on a new phone. If this wasn't you, tell the church office." A church tablet at the back table can be set up for an usher whose email the office controls.

## Keeping it safe

- **Service hours only:** a pass works only within a window around each service in the services list (default: 90 minutes before to 3 hours after each service time; a church setting). Outside the window the page says "This opens on Sunday at 8:15 am" and accepts nothing. Teachers can still finish a report for the last 14 days, but only inside a window.
- **Scope checks on the server for every request,** not just hidden buttons. A class pass can read only its class roll (names, and for children a parent's name and phone for absentee follow-up; no addresses, no notes, no giving, no spiritual records) and can write only that class's attendance and report.
- **Every change is audited** with source `pass`, the person's name, the pass id, and the device. The audit history and the record itself show "Entered by Sarah Exampleton (pass, her phone)".
- **Revoke** a device on the Passes page (Settings, Passes lists every active device by person) or from the person's page; it stops working on the next request. Lost phone: revoke that device only.
- **Watching for trouble:** the Passes page shows last used, devices and IP for each pass, and flags any pass used from a new device or outside its usual pattern (more than one class or a count changed several times in a row). The weekly superintendent and clerk views show which entries came from passes.
- Rate limiting and noindex, no-store, no-referrer headers as for `/v/`. A wrong or revoked token gets the same plain "This link isn't active" page as a wrong visit link, with no hint whether it ever existed.
- **Edits after the fact:** a pass can change its own entries for 14 days (audited, old value kept). After that, only a signed-in superintendent or clerk can change them.

## Pages

- `/pass` asks for the email when the phone isn't set up, and otherwise is the person's home: their jobs as big buttons ("Record a count", "Primary class"). `/pass/in/[token]` finishes setup.
- The usher form and My class from sunday-school.md render the same in pass mode, minus the sidebar and anything outside the scope. The header shows the church logo, the person's name, and "Not you? Tell the church office."
- Signed-in users keep using the normal pages; passes are an extra door, not a replacement.

## Checks

- Integration: the email form sends only to a matching member or attender who holds a job, answers identically in every case, and respects both rate limits; a link works once and not after 15 minutes; a class pass cannot read another class, a person page, or any API outside its scope (403 for each); an usher pass can only post counts; requests outside service hours are refused; revoked pass and revoked device stop at once; a third device revokes the oldest and emails the person; the pass token is never stored or logged in plain text and is gone from the URL after setup.
- Audit: every write from a pass has source `pass`, person and device.
- Playwright: request a link by email on a 400px phone, open it from the test mailbox, set up the phone, take a class roll, add a visitor, submit; revoke and see the page close.
- docs/SECURITY.md: add a Passes section describing the scope, hours window, device limit, and what someone holding a lost phone could and could not do.
- DECISIONS.md: "Ushers and teachers sign in a phone once by an emailed link to the address on their church record; the phone is then a pass (scoped to their job, service hours only, revocable, audited) instead of a user sign-in (December 2026)."

## The MCP server

Passes are never an MCP credential: a pass device token is refused at `/mcp`, and no MCP tool creates, lists or revokes passes or pass devices. Note this in docs/MCP.md and docs/SECURITY.md.

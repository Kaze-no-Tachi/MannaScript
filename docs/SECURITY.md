# Security notes

How MannaScript protects the church book in places that need a closer look. The rules that apply
everywhere (every permission checked on the server, giving data only for giving permissions, an
append-only audit log, no Social Security, bank, routing or card numbers) are in CLAUDE.md and the PRD.

## Passes (ushers and teachers without a sign-in)

A pass is a phone or tablet that an usher or Sunday school teacher signed in once, with a link sent to
the email on their church record (or a QR code an administrator shows them in person). It is not a user
account: no password, no two-factor, no roles. Code: `src/lib/server/pass/`.

### What a pass can do

- **Only the person's jobs, checked on every request.** An usher (the Usher switch on their page) gets the
  service head count form. A teacher, helper or current substitute of an active Sunday school class gets
  that class: its roll and its weekly report. Someone who teaches two classes gets both. Take the job
  away and the pass loses it on the next request.
- **Only a living member or attender.** If the person is removed from the church book, dies, is
  dismissed, or becomes a visitor or prospect, their devices are revoked in the same change.
- **Only around service times.** By default from 90 minutes before to 3 hours after each active service
  in the services list (Settings › Passes sets the minutes). Outside that window the page says when it
  opens next and every write is refused.
- **Nothing else.** The device cookie is scoped to `/pass` (httpOnly, SameSite=Lax, Secure over https),
  so the browser does not even send it to the rest of MannaScript. Every other page and `/api/v1` treat
  the phone as signed out. A class pass reads names on its class roll (for children, a parent's name and
  phone for absentee follow-up), never addresses, notes, giving or spiritual records. Its "already in
  the church book?" search when adding a visitor finds only earlier visitors and prospects, by name,
  without their household. It cannot assign visits (that stays with signed-in teachers).
- **Only recent entries.** A pass enters or changes counts and class reports for the last 14 days, and
  an usher's pass changes only the counts it entered itself. Older entries are changed by a signed-in
  superintendent or clerk.

### Getting one

- `/pass` asks for an email and always answers the same sentence, whether or not the email belongs to
  anyone, so the form cannot be used to find out who is in the church book. The emails are sent after the
  answer, so timing does not tell either.
- A link is sent only to a living member or attender with that email on file who holds a job. At most 3
  links an hour go to one address and 10 an hour from one client address.
- The link is random (32 bytes), works once, and stops after 15 minutes. Opening it changes nothing
  (mail scanners open links too); the person taps "Use this phone", which marks it used, sets the device
  cookie and moves to `/pass`, so the token is not left in the address bar.
- At most 2 active devices per person. Setting up a third revokes the oldest and emails the person "Your
  pass was set up on a new phone. If this wasn't you, tell the church office."
- A device stops working after a year without use.

### Tokens

- Only SHA-256 hashes of link and device tokens are stored (`pass_login`, `pass_device`), the same
  hashing as visit links. Neither token is ever written to the audit log.
- Pass pages, like visit links, are sent with noindex, no-store and no-referrer, and are rate limited per
  client address (600 requests a minute, counted apart from visit links so a church wifi full of phones is
  not locked out; 20 unknown links in 10 minutes then 429 for a while). An unknown, used or expired link
  gets the same plain "This link isn't active" page, with no hint whether it ever existed.

### Watching and revoking

- Every change made with a pass is audited with the person's name and device ("Sarah Exampleton (pass,
  iPhone, Safari)") and meta `source: pass`, the person and the device.
- Settings › Passes (administrators who manage users) lists every active device with when it was set up,
  last used and from which address, and flags a device set up this week, a pass used for more than one
  class, and a count changed several times in a day. Revoke there or on the person's page; it stops on the
  next request.

### A lost phone

Someone holding a lost phone that still has a pass could, during service hours only, enter or change head
counts (an usher's pass) or take the roll and send the report for that person's own class (a teacher's
pass), recorded under the owner's name. They could not open any other page, any person's record, the
API or MCP, and the pass stops as soon as the office revokes that device. Revoke the lost device only;
the person's other phone keeps working.

### MCP

A pass is never an MCP credential: `/mcp` accepts only OAuth and personal access tokens of user
accounts, a pass device token is refused there, and no MCP tool creates, lists or revokes passes.

## Email

Every email MannaScript sends goes through one place (`src/lib/server/email/`), so the rules hold for all
of them:

- **Nothing sensitive in the body.** No giving amounts (a statement is the attached PDF), no pastoral notes,
  no health details, and no one else's address unless the email's purpose is that person's visit. Digests
  carry names and next steps only.
- **Links that open data stay short-lived or single-use**, as before: password links (48 hours, once), pass
  links (15 minutes, once), visit links (until they expire, "Don't forward it").
- **The sent-mail log never keeps a body or a link.** It records who, which email, the subject, the status
  and the mail server's error. The message waits in its pg-boss job sealed with a key derived from
  AUTH_SECRET, and finished jobs are deleted after an hour.
- **Security notices** (password changed, two-factor turned off or reset, passkey added, an app connected, a
  sign-in from a new device) go after the change and never contain a code or a link that undoes it. They,
  and the other account emails, cannot be turned off.
- **Administrators hear about sign-in attacks:** the tenth failed sign-in for one account within an hour
  emails everyone with admin.settings, once.
- **No tracking.** The only image is the church logo, attached inline. Links are not rewritten.
- **Unsubscribe links** are signed for one recipient and one digest. Opening the link changes nothing; the
  button on the page does.
- **The deliverability check** (SPF, DKIM, DMARC) is a DNS lookup made only when an administrator presses
  Check. It is the only outside call besides sending mail.

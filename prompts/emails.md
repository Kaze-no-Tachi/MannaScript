# Email that looks like it came from the church

Today MannaScript sends a handful of plain-text emails, each written inline where it's sent (password link, visit links, pass links, backup alerts, statements). Build one email system: a branded layout, a template for each email, a sent-mail log, and settings to turn the optional ones on or off. Then add the emails that are missing, starting with a proper invite. No em dashes in any email or UI text.

## 1. The system

- **One layout,** HTML plus a plain-text version of every email, built from the church branding (logo, name, colors from Settings, Church details): a header with the logo and church name, the body, one clear button where there's an action, the link written out under the button for anyone whose button doesn't work, and a footer with the church's name, address and phone, and a line saying why they got it. Large readable type, works in dark mode and in Outlook, no images other than the logo, no tracking pixels or link tracking.
- **From and reply-to:** sent as "Maranatha Baptist Church <the configured from address>", with reply-to set to the church office email (a new field in Church details; falls back to the from address).
- **Templates in code,** one module per email in `src/lib/server/email/`, each with a fixed structure. In Settings, Email, an admin can edit each one's subject line and its opening paragraph; the security wording, links and expiry lines are fixed and can't be edited.
- **Sending goes through pg-boss,** with retries (3 tries over about 15 minutes) so a slow mail server doesn't fail a page.
- **Sent mail log** (Settings, Email, Sent mail; `admin.settings`): time, to, which email, status (sent, retrying, failed, with the error), and who caused it. Never store the body, and never store a link with a token in it.
- **Test send:** "Send a test email to me" shows the layout with sample content.
- **Deliverability check:** Settings, Email shows whether SPF, DKIM and DMARC records exist for the from address's domain (a DNS lookup on demand), each as found or missing with a one-line explanation. It doesn't block sending.
- **Turning emails on and off:** the required ones (marked below) can't be turned off. Optional ones have a church-wide switch, and digests also have a per-user opt-out on My account and a one-click unsubscribe link (a signed token for that user and that digest only).
- **Nothing sensitive in an email body:** no giving amounts (statements go as a PDF attachment), no pastoral notes, no health details, no addresses of other people except where the email's purpose is that person's visit. Links that open data are single-use or short-lived as they are now.

Replace every existing inline `sendMail` call with its template.

## 2. The emails

**Account (all required)**
- **Invite** (new): when a user is created without a password. "Pastor Smith added you to Maranatha Baptist Church's MannaScript." Their role in plain words ("as a Clerk and Treasurer"), what MannaScript is in one line, a "Set your password" button (the existing link, with its expiry stated), and, when Google sign-in is configured, "Or sign in with Google using this email address." If the link expires unused, the Users page shows "Invite expired" with "Send a new invite".
- **Password link** (existing, admin-sent) and **Forgot password** (the self-service one on the sign-in page, if it exists): branded, with "If you didn't ask for this, you can ignore it."
- **Security notices** (new) to the user, each with "If this wasn't you, contact the church office": password changed, two-factor turned off or reset, a passkey added, a new MCP app connected, signed in from a new device (new device = a user agent and IP range not seen in the last 90 days). Sent after the change, never containing a code or link that undoes it.
- **Access changed** (new): when their roles change, the new roles in plain words.

**Passes and visit links (required)**
- Pass setup link and "Your pass was set up on a new phone" (existing): branded.
- Visit link (existing): branded, keeping "Don't forward it".

**Visitation (optional, on by default)**
- **You've been assigned a visit** (new): to the assigned worker with an email, naming the person and the next step, with a link to My visits (users) or a note that the leader will send their visit link (non-users). One email per assignment, or batched if several are made within 10 minutes.
- **Follow-ups due this week** (new, digest): Monday morning, to each worker with follow-ups due or overdue: names and next steps, a link to My visits.

**Sunday school and attendance (optional, off by default)**
- **Missing lately** (new, digest): Monday, to each teacher, the students who have missed three Sundays, with a link to My class.

**Giving (required where used)**
- **Contribution statement** (existing): branded, the PDF attached, the year and the church's thank-you line from Statement wording in the body, no amounts in the body.

**Admins (required)**
- **Backups** (existing): backup failed, or the off-site copy is stale. Branded, to everyone with `admin.settings`.
- **Sign-in problems** (new): to admins when one account has 10 failed sign-ins in an hour.

**Pastor (optional, off by default)**
- **Weekly summary** (new, digest): Monday, to roles chosen in Settings (default Pastor): last Sunday's attendance by service, new visitors, salvations and baptisms recorded, follow-ups overdue, birthdays and anniversaries this week. Counts and names only; links into MannaScript.

Later prompts (prayer list, the Without Ceasing bridge) add their emails through this system.

## Checks

- Unit: every template renders HTML and text with sample data and no `undefined`; the edited subject and opening paragraph show; a token link never reaches the log; the unsubscribe token only unsubscribes that user from that digest.
- Integration: retries on a failing SMTP server, then failed in the log; required emails ignore the off switch; new-device detection.
- Playwright: Settings, Email: edit the invite's subject, send a test, see it in Sent mail; create a user without a password and see the invite queued.
- Render each template to a PNG in light and dark for docs/emails/ so they can be reviewed.
- DECISIONS.md: "All email goes through one branded layout and template set with a sent-mail log; required account and security emails can't be turned off (December 2026)."

# Users: a cleaner list and a detail window

The Users page (Settings, Users) is a wide row of columns and five link buttons, and it says nothing about when someone last signed in. Make the list scannable, and put everything about one user in a detail window. Fix the Modal chaining bug first if it hasn't landed (Departments, Edit). No em dashes in any UI text.

The data is already there: `session` (created, `lastSeenAt`, IP, user agent), the audit log's `sign_in` and `sign_in_failed` entries (method in meta), passkeys, the Google account link, password reset tokens, MCP connected apps and personal access tokens.

## The list

Columns, sortable:

- **Name:** the name, and the email under it in smaller muted text. A "Disabled" chip when disabled. If linked to a person, the name links to that person; a small "Not linked" chip otherwise.
- **Roles:** chips, the first two and "+1" for more (all of them on hover and in the detail window).
- **Sign-in:** small icons with text for the methods they have (Password, Google, Passkey), and the two-factor state as one short chip: "Two-factor on" (green), or "Needs two-factor" (amber) only where policy requires it for their roles and it's off. Drop the long "Sees giving without two-factor" chip from every row.
- **Last active:** from the latest session's `lastSeenAt`, as "Active now" (under 5 minutes), "Today, 2:14 pm", "Yesterday", "Dec 12", and "Never signed in" or "Invite not used" when there's no session. Sorts by the real time.
- **One action:** a "Manage" button (or clicking the row) opens the detail window. Remove Edit, Password link, Disable and Delete from the row.

Above the list, one amber note when anyone with a giving role lacks two-factor: "2 people can see giving without two-factor." with "Show them" (filters the list) and, for `admin.settings`, "Require two-factor for giving roles". Counts at the top: active, disabled, never signed in.

## The detail window

`/settings/users/[id]` as a full page in the normal layout (not a modal, so it can be linked and sorted), with the B2 sections, all open by default:

1. **Account:** name, email, linked person (link, or "Link to a person" picker), status, created when and by whom, last changed. "Edit" here edits name, email, linked person.
2. **Roles and access:** role chips with "Change roles". Under them, a plain summary of what those roles allow: "Can see giving: yes. Pastoral notes: no. Can manage users: no." from the permission matrix.
3. **Sign-in and security:**
   - Methods: password set or not (and when last changed), Google linked or not (the Google email), passkeys with their names and when added (remove one).
   - Two-factor: on or off, required or not by policy, "Reset two-factor" (audited; they set it up again at next sign-in).
   - **Last sign-in:** date and time, method, device ("Chrome on Windows", parsed from the user agent), IP. **Failed sign-ins in the last 30 days:** count, with the last few (time, IP). Any lockout and when it ends.
4. **Sessions:** each active session: device, IP, signed in at, last active. "Sign out this session" and "Sign out everywhere" (audited).
5. **Invite:** if they've never signed in: when the link was created, whether it's used or expired, and "Send a new link" (the existing password link, emailed when mail is set up, and shown to copy). Once they've signed in, this section is hidden.
6. **Connected apps:** MCP connections and personal access tokens: name, scopes, created, last used, "Disconnect".
7. **Recent activity** (needs `audit.view`): their last 20 audit entries (time, action, what, linked where possible) and "See all in Audit history" filtered to them.
8. **Danger zone:** Disable or Enable, and Delete with the existing guards and messages.

Everything on this page needs `admin.users`; recent activity also needs `audit.view`. A user viewing their own record from My account sees sections 1, 3, 4 and 6 for themselves (sign out other sessions, remove a passkey), not roles editing or the danger zone.

## Checks

- Unit: "Last active" wording at the boundaries; user agent parsing for Chrome, Safari, Edge, Firefox on Windows, Mac, iPhone, Android; "Needs two-factor" only when policy requires it.
- Integration: sign out everywhere ends every session; reset two-factor is audited; a user without `audit.view` doesn't get Recent activity; failed sign-ins counted from the audit log.
- Playwright: the list at 1280px fits without horizontal scroll; Manage opens the page; sign out a session; send a new link for a never-signed-in user.
- DECISIONS.md: "Users list shows last active and one Manage action; everything about a user lives on its own page (December 2026)."

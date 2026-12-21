# Prompt: removing users

Read CLAUDE.md first. Small, self-contained. It can run before or after the other open prompts. Commit when done, keep tests green, and update docs/PROGRESS.md.

## The problem

Settings › Users can only untick "Can sign in". There's no way to remove someone who should never have had an account (a test user, a typo, a volunteer who left), and the disabled account stays in the list forever, still holding its password hash, two-factor secret and any passkeys or Google link.

A plain `DELETE` from the user table would break history: audit rows, visits, offerings counted, statements issued and other records point at the user (7 foreign keys in `schema.ts`). The church needs to keep the name on those records.

## What to build

1. **Disable (rename of what exists).** Replace the "Can sign in" checkbox with an explicit **Disable** / **Enable** action on the user's row and in the edit dialog. Behavior is unchanged: sessions end at once, the account can't sign in, and it can be turned back on.
2. **Delete user.**
   - **For a user who never did anything** (no references beyond their own sessions, sign-in audit rows and settings): truly delete the row and everything that belongs only to it.
   - **For everyone else:**
     - Mark the user deleted (`deleted_at`).
     - Wipe everything that could be used to sign in: password hash, two-factor secret and backup codes, passkeys, Google link, sessions, reset tokens.
     - Remove their role assignments, and unlink their person record.
     - Free the email so it can be used for a new account; enforce uniqueness only among users that aren't deleted.
     - Keep the user's name, so history still reads "counted by Jane Smith".
   - **Hide deleted users** from the Users list, pickers and assignment lists. Settings › Users gets a "Show deleted" toggle that lists them, read-only.
   - **Confirmation** names the person and says which kind of delete will happen: "Delete Jane Smith? She can no longer sign in. Her name stays on the 42 records she worked on." Deleting can't be undone; disabling can.
3. **Guards.**
   - Only admin.users can disable or delete.
   - You can't delete or disable yourself.
   - The existing rule stays: at least one active user must keep the Administrator role (the check in `updateUser`).
   - Deleting a user who is the visitation assignee of open follow-ups asks who should take them over first (another worker, or unassigned). If `prompts/visitation-teams.md` has already moved assignments to people, this only applies to user-linked assignees.
4. **Audit.** One row for each disable, enable and delete, recording what was wiped (not the secrets themselves).

## Tests

- A never-used user is fully removed.
- A user with history is soft-deleted: they can't sign in by password, passkey or Google; their name still shows on an offering they counted; the email can be reused for a new user.
- Self-delete is refused, and the last administrator can't be removed.
- Open assignments must be reassigned.
- The permission matrix covers the new routes.

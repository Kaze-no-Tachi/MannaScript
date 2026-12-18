# Prompt: smooth and simplify the clerk and treasurer workflows

Paste everything below the line into Claude Code at the root of this repository.

---

These fixes come from a walkthrough of the running app as the Treasurer and the Clerk. Finish and commit the phase 2 milestone you are in the middle of first, with the suite green. Then make these changes, following the same working rules as before: tests first, whole suite green (`scripts/test.sh`, type check included), `docs/PROGRESS.md` updated, a commit per group below, and every judgment call in `docs/DECISIONS.md`. Do not ask me questions; decide, record the decision, and keep going.

Goal: fewer steps and fewer chances to record something wrong, for church volunteers who are not technical. Do not remove any capability; move rarely used fields out of the main path instead.

## 1. Adding a person and their membership in one step

Today "Add a person" can only create attenders, visitors and prospects, and the clerk must then open the person's page to record how they were received. Joining is the clerk's most common task.

- Put a required "How are they joining?" choice on the add form: Visitor, Attender, Prospect, Received by experience and baptism, Received by letter, Received by statement.
- When a "Received" option is picked, show the received date (default today) and the optional business meeting date. "By letter" also shows "From which church". "By experience and baptism" also shows the baptism date and baptized by, and saves the baptism record in the same save.
- One save creates the person, the household link and the membership event (and baptism record when given), each with its own audit row, all in one transaction. A failure saves nothing.
- Tests: each option creates exactly the right records and audit rows; a failed save leaves nothing behind; the person is on the roll as of the received date.

## 2. A shorter add form

- Remove "Date of death" from the add form (it stays on the edit form and in the dismiss-by-death event).
- Remove the person-level address block from the add form. The household address is the address. Add a small "Lives at a different address" link that reveals the person address only when needed.
- Move "Wedding date" and "First visit" off the add form to the person's edit page. Exception: when "Visitor" is picked, show "First visit" (default today).
- Keep on the add form: first and last name, goes by, mobile, email, birth date, household (new, existing, none) with role, how they are joining, photo.
- Tests (Playwright): a clerk adds a member received by letter, with a new household and a photo, from one form.

## 3. "Baptized elsewhere" flags only what needs attention

Every member received by letter currently shows an amber "Elsewhere" chip, so the color stops meaning anything.

- Add an "accepted" decision to a baptism recorded at another church: accepted (default when the person is received by letter from a church of like faith) or needs baptism here.
- Amber "Needs baptism" shows only for: not baptized, or baptism elsewhere not accepted. An accepted baptism elsewhere shows plain "Yes (elsewhere)".
- The "needs baptism here" list uses the same rule.
- Migration: existing baptisms elsewhere for people received by letter become accepted; others keep needing attention. Record this in DECISIONS.
- Tests: the chip and the list follow the rule for each case.

## 4. Gift entry: fewer keystrokes, no wrong method

- Remove the Method dropdown from batch entry. A check number means Check; no check number means Cash. Keep an "Other" method behind a small link for the rare card or bank transfer entry, and make it reset after each gift.
- Nothing carries over from one gift to the next except the batch: after Add (or Enter), every field resets and focus returns to the envelope box. The loose cash checkbox resets too.
- Validation messages appear next to the field in plain words ("Enter the check number" is no longer needed; "Enter an amount" is). Never show internal field names such as `checkNumber`, and the page must not jump when a message appears.
- Tab order: envelope, then each fund amount, then check number, then Add.
- Tests: a gift with a check number is saved as Check; a gift without one as Cash; after a loose cash gift the next envelope gift is not marked loose or cash by default; Playwright enters a mixed batch with only the keyboard and balances it.

## 5. Giving totals count only closed batches

An open, unbalanced batch already shows in a giving unit's totals and in the dashboard's "Given this year".

- Giving unit totals, fund reports, the dashboard figure and statements count only contributions in closed batches plus imported history.
- Open batch gifts show on the giving unit page in a separate "Pending (open batch)" section with a link to the batch, visible to roles that may see that batch.
- Tests: totals ignore open batches; closing the batch moves the gifts into the totals.

## 6. No one-click deletes in giving history

Every contribution row has a Remove link, including imported Servant Keeper history.

- Remove the Remove link from the giving unit page.
- Gifts in an open batch are removed only from inside that batch.
- Gifts in a closed batch are corrected by reopening the batch (Treasurer and a reason, as now).
- Imported gifts: a "Correct" action, Treasurer only, that requires a written reason, writes an audit row with before and after, and voids the row (soft delete, kept in the audit trail) rather than deleting it. Voided rows are excluded from totals and statements.
- Tests: no role can delete a contribution from the giving unit page; voiding an imported gift needs the Treasurer and a reason and writes one audit row; voided gifts leave totals and statements.

## 7. Remove stale phase 2 wording

- The giving unit page still says "Weekly giving entry starts in phase 2" and shows a disabled "Year-end statement (phase 2)" button. Remove the banner's phase 2 sentence (keep the "imported from Servant Keeper on" date). The statement button links to the statements feature if it exists yet, and is hidden (not disabled) if it does not.
- Search the whole UI for any other "phase 2" or "coming soon" text and fix it the same way.

## 8. One Giving section, a simpler dashboard

- Replace the separate Giving, Batches and Funds sidebar items with one "Giving" item. Its page has tabs: Giving units, Offerings (the batches), Funds. Old URLs redirect.
- Call batches "Offerings" everywhere a volunteer sees them (keep `batch` in code and the API).
- Dashboard: keep the three figures and "Recent changes". Replace the row of shortcut buttons with one primary action that fits the role: Treasurer and Counter get "Record an offering"; Clerk gets "Add a person"; others get none. Everything else is already in the sidebar.
- Update the permission matrix tests for the new routes and redirects.

## 9. Every name is a link

- On a member profile, family members (household and other relationships) link to their profiles.
- The household page shows a "Giving unit #NNN" link for roles with giving view, the same rule as the member profile.
- Anywhere a person or household name appears in a table or list, it links to their page when the viewer may open it, and is plain text when they may not. Test both.

## 10. Small fixes

- Empty values (no phone, no check number) are left blank, not shown as a dash or "None".
- The demo seed must not put a business logo on a household; household photos in the seed are empty or neutral placeholders. If the current demo database has a real logo as the Demoford household photo, that came from a manual test upload, not the seed; leave the data alone.

## 11. Members and Visitors as separate pages

Read the new "Visitors and visitation" section in `docs/PRD.md`. This group builds only its pages; visitation records come in phase 3.

- Keep one people table. Do not split the data; this is a change to pages and navigation only.
- **Members** (sidebar) shows the church roll only: members and non-resident members, with a filter for former members and the deceased.
- **Visitors** (new sidebar item, right under Members) shows visitors, prospects and attenders: name, household, status, first visit, phone, sorted by first visit, newest first. Leave room in the layout for last contact, assigned to and next step, which phase 3 fills in.
- The one-step join form from group 1 opens from both pages; started from Visitors it defaults to Visitor, from Members to a "Received" option. Joining moves the person from Visitors to Members with nothing re-entered.
- Same permissions as the people list today. Only pastoral notes stay locked.
- Tests: a visitor never appears on Members and a member never on Visitors; joining moves the person between the two lists; the permission matrix covers the new page.

## Done means

All eleven groups done and committed, suite and `scripts/smoke.sh` green, mockup-level polish kept, and a short summary to me: what changed for the clerk, what changed for the treasurer, test counts, and any decision I should look at.

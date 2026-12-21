# Prompt: polish pass (no new features)

Read CLAUDE.md first. Run this after `prompts/demo-fixes.md` and `prompts/visitation-teams.md`, or fold it into whichever is running last. **No new features.** Every item below smooths something that already exists. If a fix starts turning into a feature, stop and note it in docs/OPEN-ITEMS.md instead.

These come from a walk-through of the live demo as the treasurer and administrator. Commit in small groups, keep all tests green, and add before and after screenshots to `docs/screenshots/polish/`.

## A. Things that look wrong

1. **Slashed zeros.** Atkinson Hyperlegible Next shows a slashed zero, so dates read "2Ø26" and money "$9,975.ØØ". Turn the slashed zero off everywhere (`font-feature-settings` / `font-variant-numeric`); keep tabular numbers in tables and money.
2. **Recent changes on the dashboard** read "Jeremy Roman updated a person(open)". Name the record ("updated Caleb Demoford"), add the missing space, and make the name the link instead of a separate "(open)".
3. **The tag field placeholder is cut off** ("for example needs a ric"). Use a shorter example ("for example piano") or make the field wider.
4. **The sidebar wraps "Church book" onto two lines** when it has a badge. Make the badge fit, or shorten the menu label so it fits on one line at the normal sidebar width and at large print.

## B. Duplicate or conflicting controls

5. **Three "Record an event" buttons on the member page** (header, Church book section, Spiritual records section). Keep the header one. The section buttons should open the dialog with that section's choices preselected, so label them "Add" with the section's icon.
6. **Two "Edit" buttons on the member page** (header and Contact) go to the same form. Keep one in the header. The Contact section's button should jump to the Contact section of the form (`#contact`).
7. **Giving has two menus that disagree.** The sidebar lists Offerings, Gifts outside offerings, Statements, Faith promise, Funds and Deposits. The tabs at the top of the page list Giving units, Offerings, Faith promise, Statements, Funds and Deposits. Remove the top tabs, and add "Giving units" to the sidebar so there's one menu, in one order, with the current page highlighted.
8. **One-time actions sitting on everyday pages.** "Import from Servant Keeper" on Members and "Import giving history" on Giving belong in Settings › Import. Remove them from the list pages, and keep a short link in the empty state when there's no data yet.
9. **A setting on a list page.** "Require a second counter to sign off" is a checkbox above the Offerings list. Move it to Settings › Church details › Giving.

## C. Lists that are heavy to read

10. **Visitors rows carry four stacked links** (Record a visit, Assign, Record an event, Join), which makes every row tall.
    - Keep **Record a visit** as the one visible button and put the rest in a row "More" menu (keyboard accessible).
    - Rename "Join" to **"Receive as member"**.
11. **The Visitors filters** take three rows (type chips, follow-up chips, Source dropdown) plus a separate tag box. Put search, type, follow-up, source and tags in one compact filter bar that wraps cleanly, with an "Active filters" summary that can be cleared.
12. **The yellow stripe** on some Visitors rows has no explanation. Either add a short legend ("Needs follow-up") or remove it in favor of the existing status pill.
13. **Columns that never change.** Status always reads "Member" on the church roll view of Members, and Kind always reads "Household" on Giving units. Hide a column when every row in the current view has the same value.
14. **Household names repeat "household"** in lists ("Demoford household" in every row). Show "Demoford" in list columns, and keep the full name on the household's own page.
15. **Giving units search needs a button click**, while Members and Visitors search as you type. Make Giving units search as you type too (debounced), and keep Enter working.

## D. Access and empty states

16. **Locked sections shown to people who can't use them.** The member page shows a "Pastoral notes: Locked, only the Pastor role can see these notes" card to everyone else. Hide sections the viewer has no access to; don't show a locked card.
17. **"Letter of transfer"** shows as a dimmed button with no visible reason. Hide it until there's a dismissal by letter, or show the reason in visible text, not only in a tooltip.
18. **The dashboard counts** ("Visitors not contacted in 7 days: 2", "My follow-ups") are plain numbers. Make each card link to the matching filtered list, as the "Saved but not yet baptized" card already does.

## E. Under the hood

19. **Svelte "state_referenced_locally" warnings** (about 40 in the build log). Many are real bugs: moving from one member to another, or changing a filter in the URL, can leave a form showing the previous person's values because `$state(data.x)` only copies the first value.
    - Fix each one properly: use `$derived`, or reset the value when `data` changes.
    - Add a Playwright test that goes from one member's edit page to another's without a full reload and checks the fields.
    - Also fix the "Quoted attributes" warning and the unused `.divider` CSS.
20. **SvelteKit deprecation.** `config.alias` is deprecated; move to subpath imports (`#lib/...` or the documented replacement) so the build log is clean.
21. **The build log** should end with no warnings. Add a check (CI script or `pnpm build` wrapper) that fails on new Svelte warnings.

## Done means

Every item fixed or moved to OPEN-ITEMS.md with a reason. No new features. Tests green, the build log clean, screenshots saved.

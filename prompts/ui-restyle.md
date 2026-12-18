# Prompt: restyle MannaScript in the B2 look, with dark mode

Read CLAUDE.md first; its standing rules apply. This is a visual and layout pass. Do not change what any page does, who can see it, or what it saves. Work in groups, commit after each group, and keep docs/PROGRESS.md current (add a "UI restyle" table).

## The target

The approved design is in `docs/mockups/b2/`: six screens, each in light and dark.

| Screen | Light | Dark |
| --- | --- | --- |
| Member profile | Member.html | MemberDark.html |
| Household | Household.html | HouseholdDark.html |
| Edit person form | PersonForm.html | PersonFormDark.html |
| Giving unit | GivingUnit.html | GivingUnitDark.html |
| Church details form (settings) | ChurchForm.html | ChurchFormDark.html |
| Dialogs: record an event, record a one-off gift, edit household | Dialogs.html | DialogsDark.html |

Screenshots are in `docs/mockups/b2/shots/` (taken without the web font, so letter shapes differ; the HTML is the reference). Open the HTML files in a browser and match them. Mockup data is demo data; use the app's real data. Where a mockup and the app disagree on what a page does or shows, the app wins and the mockup only shows the look. Pages without a mockup (dashboard, lists, reports, giving batches, admin, sign in) get the same treatment by analogy.

The style in one paragraph: big, easy print (Atkinson Hyperlegible Next, 17 to 18px body); a dark navy sidebar card; content in white (or dark navy) section cards with 18px corners and a soft shadow, no borders; each section is a folding card, open by default, with a round chevron, a tinted icon tile, a title, an optional one-line subtitle, and its actions on the right of the header; forms stacked vertically in sections; 44px buttons; 50px filled fields.

## Group 1: tokens, fonts, and the theme switch

1. Replace the color block in `src/app.css` with two sets of CSS variables taken from the mockups' `<style>` (`.app` and `.app.dark`). Use these names (or a clearly prefixed version of them, your call, but use them everywhere): `--bg --wash --sf --sf2 --ln --fb --fbg --tx --mu --t2 --lk --pr --onp --pt --ptx --sd --stx --sab --sat --sh --rk --rkb --gd --gdb --gn --gnb --nv --nvb --gy --gyb --ok --okb --wn --wnb --scrim`. Light set on `:root`, dark set on `html[data-theme="dark"]`, plus `color-scheme: dark` there. No hard-coded colors left in components; grep for `#` color literals and `rgba(` in `src/` when done and justify any that remain (the logo SVG is fine).
2. Update `brand/tokens.css`, `brand/tokens.json` and `brand/BRAND.md` to match (keep the brand blue, gold and Libre Caslon wordmark; add the dark set and the section tint pairs).
3. Fonts: bundle Atkinson Hyperlegible Next (400, 500, 600, 700, 800; it is SIL OFL) as woff2 in `static/fonts`, from the `@fontsource/atkinson-hyperlegible-next` package or the official release. No requests to Google or any other outside host at runtime. Keep Libre Caslon Text for the wordmark only. Remove Inter once nothing uses it.
4. Theme preference per user: add `theme` to the user table (`'system' | 'light' | 'dark'`, default `'system'`) with a migration. A form action saves it (no new permission; every signed-in user can set their own; write an audit row like other account changes).
5. No flash of the wrong theme: in `hooks.server.ts`, put `data-theme` on `<html>` with `transformPageChunk` when the user chose light or dark. For `system`, an inline script in `app.html` (a few lines, no dependencies, allowed by the CSP; use a hash or nonce if a CSP is set) sets `data-theme` from `prefers-color-scheme` before first paint, and follows changes.
6. The switch: a button at the bottom of the sidebar, above the user card, exactly as in the mockups ("Dark mode" with a moon, or "Light mode" with a sun; `aria-pressed`). It flips between light and dark and saves. Under the user's account page, offer all three: Match this device, Light, Dark. It works without JavaScript (a form post) and updates instantly with it.
7. The sign-in page follows the device setting (no user yet).
8. PDFs (statements, the visitation night sheet, reports) stay light. Printing any page prints light: add `@media print` that forces the light set and drops shadows and the sidebar.
9. `html.large-type` stays as an option and now steps up from the larger base (scale by rem). Check nothing overflows at large type at 1280px wide.

## Group 2: shell and building blocks

1. Sidebar as a rounded navy card with the white book mark and wordmark, nav links 17px, the active link as a raised pill, the theme switch, and the user card (initials, name, Sign out on its own line). Fix the bug where a long name overlaps Sign out: names wrap, and Sign out never sits on top of anything.
2. Under 900px wide the sidebar becomes a top bar with a menu button; content goes full width. Keep it simple; mobile is not a priority, but nothing should break.
3. A `Section.svelte` component: `<details open>` with `<summary>` holding the chevron, icon tile (one of the tint pairs: rk, gd, gn, nv, gy), title and subtitle. Header actions go in a slot that sits in the header row but outside `<summary>`, so pressing Edit never folds the card and screen readers don't hear buttons inside the summary. Props: title, subtitle, icon, tint, open (default true), id. Do not remember open or closed between visits.
4. Use one tint per kind of content and keep it consistent across pages: people and contact nv, membership and church roll gn, spiritual records (salvation, baptism) gd, giving nv, pastoral (locked) rk, history and audit gy. Write the mapping in BRAND.md.
5. Month groups inside a section (giving history, audit history) use the smaller inner fold from the mockups (`.mo`).
6. Buttons: primary (filled `--pr`), secondary (tinted `--pt`), small variant (38px) for section headers, danger style for void and remove. Minimum 44px tall, except small at 38px. Focus ring 3px `--pr`.
7. Fields: label above the field, 16px bold label, 50px filled field, 18px text, hint text below in `--mu`, error text below in `--rk` with `aria-describedby`. Focus shows the `--pt` ring. Placeholders are examples only and must look different from a value: lighter color, and write them as "for example Jr." Fix the Suffix field that shows "Jr." as if it were filled in.
8. Tables: 16px, header row in `--mu`, row lines in `--ln`, money right aligned with tabular numbers, no outer border (they sit inside a section card).
9. Tiles (the "Given in 2026" boxes) and pills (status chips) as in the mockups. Warning tiles use `--wnb`/`--wn`.
10. `Modal.svelte`: rounded card on the `--scrim` backdrop, header with icon tile and title, body sections, footer with the primary action on the right. Check the header text has enough contrast on the scrim in both themes.

## Group 3: forms, no more wide rows

The owner's rule: no "horizontal forms", meaning a single row of many equal-width fields stretched across the page (the current Church details form is the example of what not to do). Every form:

- is split into named sections (the mockups show which), each a `Section` card;
- stacks fields vertically by default;
- puts at most two or three short, related fields on one row (first name and last name; city, state and ZIP; month and day), sized to their content, never stretched to fill the row;
- caps text field width at about 32rem; a ZIP field is narrow, an email field is wide;
- has one sticky footer bar on long forms with Cancel and the primary action.

Apply to: add person, edit person, household edit, church details, user edit, fund edit, offering start, record a gift, noncash gift, faith promise, statements, visit record, spiritual record dialogs, and any other form you find. The person form also gets the fix for the status bug: editing someone who is a member must show their real membership status (the admin walkthrough saw Caleb Demoford, a member, shown as "Attender" on the edit form). Find the cause and add a test.

## Group 4: pages

Rework each page into section cards matching the mockups: member profile, household, giving unit, church details, and by analogy the dashboard, Members and Visitors lists, households list, church roll, spiritual records, giving (offerings, gifts outside offerings, statements, funds), reports, administration (users, settings, audit), account page, and sign in (centered card, wordmark above). Page headers follow the mockups: a header card with photo or initials, the name large, status pills, and the main actions on the right.

## Group 5: checks

1. Contrast: write a small script (unit test is fine) that checks every text and background pair you use in both themes meets WCAG AA (4.5:1 body, 3:1 large text and UI parts such as field borders and focus rings). Fix any token that fails rather than excusing it.
2. Playwright: for each mockup screen's real page, take a screenshot in light and in dark at 1440px and at 390px, and save them under `docs/screenshots/restyle/`. Look at them yourself and fix anything cut off, overlapping or unreadable before calling a group done.
3. Theme tests: the switch saves and survives a reload; `system` follows an emulated `prefers-color-scheme`; no flash (the first HTML response already carries the right `data-theme` for a saved choice); PDFs render the same as before (byte comparison where the existing tests do that).
4. All existing tests still pass, the permission matrix test included. Run `smoke.sh`.
5. Keyboard: every section folds with Enter and Space, header actions are reachable by Tab without folding the card, focus is always visible in both themes.

## Done means

All five groups committed, PROGRESS.md updated, tests green, screenshots in the repo, and a short note at the bottom of PROGRESS.md listing anything you left out and why.

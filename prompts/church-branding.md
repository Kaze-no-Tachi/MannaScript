# Prompt: church branding on printed pieces, and visitor cards

Read CLAUDE.md first. Run this after `prompts/navigation.md`, because church settings move to Settings › Church details there. Commit after each part and add a table to docs/PROGRESS.md.

## Part 1: church branding

Today every PDF uses MannaScript's own mark and colors (`templates/common.typ`: the `mark.svg` book, ink and blue). Printed pieces belong to the church, so they should carry the church's own logo, name, tagline and colors.

1. **Settings.** In Settings › Church details, add a **Branding** section next to what is already there:
   - Church name (exists) and a short name for tight spaces ("Maranatha Baptist").
   - Tagline (optional, one line).
   - **Logo:**
     - Accept PNG, JPG or SVG, up to 2 MB.
     - Clean SVG before storing it: no scripts, event handlers, outside references or embedded fonts. If that can't be done safely, refuse SVG and ask for PNG.
     - Turn raster files into a trimmed PNG with sharp, at most 1200px on the long side, and also store a 1-bit black version for cheap printing.
     - Show a preview on light and on dark.
     - Store it with the existing photo storage.
   - **Colors:** a primary color and an accent color, each with a color picker and a hex box.
     - Show a live sample of a heading, a rule and a table header in those colors.
     - Warn (but allow) when the primary color is too light to read as text on white (below 4.5:1). Printed body text always stays near black.
   - **Contact block for print:** street address, city, state, ZIP, phone, email, website, and pastor's name. Reuse what Church details already stores; don't keep two copies.
   - **Service times:** free lines such as "Sunday School 10:00 a.m.", in the order typed.
   - "Print sample" makes a one-page PDF with the letterhead, colors and logo, so the church can check it on their printer.
2. **Printed pieces.** Replace the MannaScript mark and colors in `common.typ` with the church's, falling back to MannaScript's when nothing is set. Every template uses the shared letterhead:
   - pictorial directory: cover page with logo, name, tagline, address, service times and pastor; running header with the short name;
   - giving statements: letterhead only, with the IRC 170(f)(8) wording and layout unchanged and existing reprint tests still byte-identical for statements already issued (store the branding used at issue time with the run, so a reprint looks like the original);
   - letter of transfer, clerk report, deposit report or slip, visitation night sheet, group rosters.

   No MannaScript name or mark on church documents.
3. **Screens.**
   - The sign-in page shows the church logo and name above the form.
   - The sidebar header shows the church logo (small) and short name under the MannaScript wordmark, where the church name already appears.
   - The app's own colors stay MannaScript's in both themes, so contrast stays tested. Church colors are for print only.
4. **Permissions and audit.** admin.settings edits branding, and each change writes an audit row naming the fields changed. The logo file is served only to signed-in users and to the sign-in page.

## Part 2: visitor cards

A card handed to the person who goes on a visit, with what they need to know, and a back side to report what happened.

1. **Format.**
   - 4 × 6 inch cards, printed either one per 4 × 6 card or four per letter sheet with light cut marks (a choice when printing; remember the last choice per user).
   - Front and back, ready for duplex printing (back pages mirrored to line up on the long edge).
2. **Front.**
   - Church logo and short name, small.
   - The person's name, large.
   - Their household, with names and ages of the people living there.
   - Address in big print, and phones.
   - How they came: first visit date, invited by.
   - The reason for this visit: first-time visitor, follow-up, absent member, shut-in, or the assignment note.
   - The last visit (date, who went, outcome).
   - Who it is assigned to.
   - The public notes from the person page, cut to fit with "more in MannaScript".
   - **Never print** pastoral notes, giving, or anything locked. Salvation and baptism status prints only when the person printing has spiritual.view.
3. **Back.** A short visit report to fill in by hand:
   - date, who went;
   - checkboxes matching the visit outcomes in MannaScript (Saved, Assurance, Prayed with, Not home, Left literature, Asked for another visit);
   - lines for notes;
   - a small QR code that opens the "Record a visit" form for that person. It still needs sign-in, and the code holds only the URL with the person's id, nothing else.
4. **Where to print from:**
   - a person's page (one card);
   - the Visitors list and follow-up lists (selected people);
   - the visitation night sheet (one card per stop, in the sheet's order, as an option next to the sheet).
5. **Permissions and audit.** Printing cards needs people.view (or visitation.log for people assigned to the printer). Each print writes one audit row listing who was printed, because the cards leave the building with addresses on them.

## Tests

- SVG cleaning, with a malicious SVG fixture that must be refused or stripped.
- The fallback to MannaScript branding when nothing is set.
- Statement reprints are unchanged.
- Visitor card contents for roles with and without spiritual.view (no pastoral or giving text can appear: assert on the PDF text).
- The QR code holds only the expected URL.
- Audit rows are written for each print.
- Playwright screenshots of the Branding section, and PNG renders of a card front, a card back and the directory cover, saved in `docs/screenshots/branding/`.

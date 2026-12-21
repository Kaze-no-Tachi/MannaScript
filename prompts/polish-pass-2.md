# Polish pass 2: make it easier to use

Run this after polish-pass.md. Same rules: no new features, no schema changes unless an item says so, no em dashes in any UI text. Each item names the page it came from (found on the live site, December 19, 2026). Fix the pattern everywhere it appears, not only on the page named.

## A. Fewer duplicate controls

1. **Household page has two "Add a person" buttons and two "Edit" buttons** (header and inside the cards). Keep one of each: "Add a person" in the People card, "Edit" in the Address and phone card. The header keeps "Add photo" only, or moves it into the Edit dialog. Same rule polish-pass applied to the member page: one action, one place.
2. **Groups card on the household page repeats a group once per person** ("Adult choir (sample) / Caleb", "Adult choir (sample) / Martha"). Show each group once with the household's members listed after it: "Adult choir (sample): Caleb, Martha".
3. **"Print cards" buttons on every section of Visits and follow-up.** visitation-teams.md replaces the cards with the one-sided sheet. Once that lands, keep one "Print visit sheets" button at the top of the page, not one per section.

## B. Empty and "None" values

4. **"None" as a value reads like data.** Household page shows "Home phone: None" and Tags shows "None" in the header plus "No tags." in the body. Rules everywhere: a missing value becomes a quiet "Add" link that opens the right field ("Add a home phone"); a card's subtitle never repeats its empty state.
5. **Dashboard cards are inconsistent.** "Saved but not yet baptized" lists names; "Visitors not contacted in 7 days" and "My follow-ups" show only a number. Every count card lists up to 5 names (linked) with "See all N" under them, and a zero card says what zero means in a short positive line ("Nothing assigned to you").
6. **"Assigned to: Nobody"** on Visits and follow-up becomes an "Assign" link that opens the worker picker in place.

## C. Dialogs and forms

7. **Record a gift dialog: Save is below the fold.** The dialog scrolls and the Save button is not visible without scrolling at a normal laptop height. Give every tall dialog a sticky footer holding the primary button and, for money dialogs, the running total ("Total $0.00 · Save gift"). Apply to Record an offering and Record an event too.
8. **Leaving a dirty form.** Closing a dialog or navigating away with unsaved typing asks "Discard your changes?" with Keep editing as the default button. Applies to dialogs and full-page forms.
9. **Enter and Escape.** Enter submits single-line forms; Escape closes a dialog (with the discard check above). Pressing "/" focuses the page's search box when not typing in a field.
10. **Long textareas** (Statement wording) start at a height that fits their current text.

## D. Sidebar and navigation

11. **The sidebar scrolls at laptop height** (Giving is cut off at 1568x774, Reports and Settings are off screen). Expand only the section holding the current page; remember any section the user opens or closes (localStorage, wrapped in try/catch). Tighten vertical spacing so all collapsed sections fit without scrolling at 768px tall.
12. **Friendly 404.** /visits returns a bare "Not found / Not Found" page with no sidebar and the word repeated. Render 404s inside the normal layout: "That page doesn't exist." plus a search box and a link to the dashboard. Add redirects for the obvious short paths people will type: /visits and /visitation to /visitation/follow-up, /giving to /giving/offerings, /people to /members.

## E. Lists and layout

13. **Directory: the ZIP wraps onto its own line** ("Sampletown, IN" then "47799"). Keep "City, ST ZIP" together (no wrap inside it) and let the street line wrap instead. Check the pictorial directory PDF for the same problem.
14. **Directory "Include visitors" looks like a plain button.** Make it a toggle that shows its state (on or off), like the filter chips on Groups.
15. **Annual clerk's report table stretches the full page width,** leaving each number far from its label. Cap report tables at a readable width (about 560px) so label and number sit close, or use dotted leaders.
16. **"Export everything I can see (zip)" sits at the top of Reports as a primary button.** It is a data export, not a report. Move it to Settings, Backups (as "Download my data") and leave a one-line link on Reports.
17. **Lists on phones.** At phone width the Members table squeezes the Household column into two lines and pushes Status off screen. Below 640px, every people list (Members, Visitors, Households, Visits and follow-up) becomes a stacked row: name and status on the first line, household and phone under it, the row's action as a button on the right. Check all list pages at 400px wide.
18. **Due dates as chips.** On Visits and follow-up the overdue date is a yellow chip, which is good; make "Due" plain text when it is not overdue and say "Due today" or "2 days late" instead of only the date.

## F. Checks

- Every item above has a Playwright check at desktop and at 400px width where it is about layout.
- Run the full test suite and a clean build with no new warnings.
- Add a line to docs/DECISIONS.md: "Polish rule: one action in one place; empty values are Add links, not 'None' (December 2026)."

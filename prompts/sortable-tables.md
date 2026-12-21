# Sortable tables, and the misaligned headers

Every table in MannaScript sorts by clicking its column headers. Fix the misaligned visitation tables first. No em dashes in any UI text.

## 0. The misaligned headers (fix first, it is live)

On Visits and follow-up (every section), the header row is squeezed to the left and does not line up with the columns under it. Same on the other three `t stack` lists (Members, Visitors, Households) at desktop width.

**Cause:** polish-pass-2 item 17 gave these tables the class `stack`, but `src/app.css` line 130 already has a global utility `.stack { display: flex; flex-direction: column; gap: 1.375rem; }`. So at every width the `<table>` becomes a flex column, and `<thead>` and `<tbody>` lay out on their own instead of sharing column widths.

**Fix:** rename the table modifier to `t-stack` (in app.css and the 4 tables) so it can never collide with the layout utility again. Add a Playwright check at 1280px that each header cell's left edge matches its column's first cell (within 2px) on Follow-up, Members, Visitors and Households. Grep for other class names used both as a layout utility and as a component modifier and report any you find.

## 1. Sorting

**One shared piece** (a Svelte action or a small `SortableTable` wrapper, your choice) used by all 28 tables. No table hand-rolls its own sort.

- **Click a header** to sort by it ascending; click again for descending. The header is a real `<button>` inside the `<th>`, with `aria-sort` on the `<th>` and a small up or down arrow shown only on the sorted column (a faint two-way arrow on hover for the others).
- **Not sortable:** checkbox, action, and menu columns.
- **Sort by the real value, not the text shown.** Each cell can carry a `data-sort` value:
  - Names sort by last name, then first name (show "Zipporah Lookalike", sort "Lookalike Zipporah").
  - Dates sort as dates; "9 days late", "Due tomorrow", "Due Dec 25" sort by their due date. "Not contacted" and blanks always go last whichever direction.
  - Money and counts sort as numbers.
  - Statuses sort in church order: Member, Non-resident, Attender, Visitor, Prospect, Former, Deceased.
  - Text sorts case-insensitive, accents ignored, numbers in text compared naturally ("Envelope 9" before "Envelope 10").
- **Ties** fall back to the table's current default order, so a sort is stable.
- **Defaults stay what they are today** (for example Follow-up by due date). A "Reset" link only appears when a non-default sort is active.
- **Remembered:** the sort goes in the URL (`?sort=due&dir=desc`) so a shared link or a printed page keeps it, and is remembered per table per browser in localStorage (wrapped in try/catch).
- **Pages with several tables of the same shape** (Follow-up sections): one sort choice applies to all of them.
- **Long or paginated lists:** if a list is loaded in pages from the server, the sort goes to the server through the same `sort`/`dir` parameters and the SQL orders by it (whitelisted columns only, never interpolated); otherwise sort in the browser.
- **Phone width:** headers are hidden in the stacked view, so stacked lists show a small "Sort by" select above the list with the same columns.
- **Print and exports** (CSV, PDF from a list page) follow the current sort.

## Checks

- Unit tests for the comparator: last-name order, dates with blanks last in both directions, money, status order, natural number order, stable ties.
- Playwright on Members, Follow-up, Offerings and Statements: click a header twice and check the order and `aria-sort`; reload and the sort is kept; the "Sort by" select works at 400px.
- Screen reader text: "Due, sorted ascending, button".
- Clean build, full test suite.
- DECISIONS.md: "Every table sorts by its headers through one shared component; the sort lives in the URL (December 2026)."

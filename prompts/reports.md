# Reports: the standard set, then custom reports

Two parts, in order. Part 1 fills in the reports a Baptist church actually asks for. Part 2 lets people build their own on top of the saved lists and filters that already exist. Run now, after passes.md. The prayer list isn't built yet: leave Prayer requests out as a subject (prayer-list.md adds it later). No em dashes in any UI text.

## 1. Standard reports

Reports becomes a page of sections: **Church book, Outreach, Attendance, Giving, People, My reports.** Each report opens on screen with a date range (This year, Last year, Last 12 months, a custom range), sorts by its headers, and exports to CSV and a branded Typst PDF. Every report respects permissions exactly as the pages do; a report whose data the viewer can't see isn't listed.

**Church book** (`people.view`)
- The roll as of any date, by status, with totals.
- Received and dismissed by month for the range, by method, with a 12-month trend line and net growth against the same range last year. The annual clerk's report stays as it is.

**Outreach** (`people.view`; spiritual parts need `spiritual.view`)
- Salvations and baptisms by month and by year, last year beside this year.
- **Visitor funnel:** of visitors whose first visit falls in the range, how many returned, were saved, baptized and joined, and the median days between steps. Each count opens the list of those people.
- Visitation activity by worker and by week: visits made, outcomes, follow-ups due and overdue.

**Attendance** (`attendance.view`, and `ss.view` for Sunday school)
- Service head counts by week with 4-week and year averages, high and low, same week last year (from sunday-school.md; link to it if it already exists, don't duplicate it).
- Sunday school by class and department over the range.
- Missing lately: people enrolled in a class who have missed three Sundays in a row, with their last attendance.

**Giving** (`giving.view` only)
- Each fund by month, this year beside last year.
- Giving units who gave, by month.
- Faith promise pledged against given, by person.
- First-time givers in the range.
- **Lapsed givers:** gave in the 12 months before the range, nothing in the last 90 days. Titled "Givers to check on", with a line at the top: "For pastoral care, not collections." Never emailed or exported with amounts unless the viewer has `giving.view`.

**People and data health** (`people.view`)
- Birthdays and anniversaries (exists; keep).
- **Missing information:** people with no birth date, no address, no phone, no email, or a member with no baptism record. Each column links to the person's Edit page. Most useful right after the Servant Keeper import.

Simple line or bar charts only where a trend matters (growth, salvations, attendance, giving by month), drawn as inline SVG that prints. No pie charts.

## 2. Custom reports

A report builder that reuses the list filter engine and `saved_list` rather than a second query system.

**Building one** (`/reports/new`, anyone with at least one of `people.view`, `giving.view`, `attendance.view`):
1. **What it lists:** People, Households, Gifts, Visits, Spiritual records, or Attendance (service counts). Only subjects the user may see are offered.
2. **Filters:** the same filter bar the lists use (status, tags, groups and classes, custom fields, dates), plus relative dates ("last 90 days", "this year", "last year") that move with time.
3. **Columns:** pick and order from that subject's fields, including custom fields and a few joined fields (a gift's giver name and envelope; a person's household and class). Drag to reorder.
4. **Group and total:** optionally group by one field (status, fund, month, class, worker) with a count, and a sum for money and counts.
5. **Sort:** by any column.
The preview updates as they build (first 50 rows and the totals), with a row count.

**Output:** on screen (sortable), CSV, branded PDF (portrait or landscape picked automatically by column count, the report's name and date range in the header, page numbers), and **mailing labels** on Avery 5160 for People and Households reports (one label per household by default, with "The Demoford Family" style names; a choice for one per person).

**Saving and sharing:**
- Save with a name and an optional description. Saved reports appear under **My reports**.
- Share with roles (Pastor, Deacons, Clerk, and so on). Shared ones appear under **Church reports** for those roles.
- **Permissions are checked column by column every time a report runs,** for whoever runs it. A shared report with giving columns opened by someone without `giving.view` runs without those columns and says "2 columns are hidden because you can't see giving." Pastoral notes are never available as columns.
- Running any report that includes giving amounts is audited (who, which report, row count). Exports are audited as they are today.

**Data:** a `report` table (name, description, owner, subject, filters, columns, group, sort, shared role keys, created, updated), soft delete, audited changes. Filters are stored as the same JSON the list filter bar uses. Queries are built only from whitelisted fields per subject, never from text a user typed into SQL.

**No SQL editor.** It would bypass the limited database role and the permission checks.

## Navigation and Coming soon

Reports stays a group: "Reports" (the page above) and "Custom reports" (`/reports/custom`, the builder and saved reports). Remove the Soon flag from Custom reports.

## The MCP server

Add `list_reports` (standard and the user's saved or shared ones) and `run_report` (by id, with an optional date range), returning rows and totals with the same column-by-column checks. No creating or sharing reports through MCP in v1. Update docs/MCP.md.

## Checks

- Unit: visitor funnel counts and medians; lapsed givers window; relative dates; column-level permission stripping; label layout fits 30 to a sheet.
- Integration: a shared report run by a teacher drops giving columns; a report on a subject the user can't see is 403; giving reports are audited.
- Playwright: build a People report (members with no birth date, grouped by household), save it, share with Deacons, open as the deacon demo login, export PDF and labels.
- Seed demo: three saved reports (Members missing birthdays, Giving by fund this year, Visitors not baptized), one shared with Deacons.
- DECISIONS.md: "Custom reports reuse the list filters and saved lists, check permissions per column at run time, and have no SQL editor (December 2026)."

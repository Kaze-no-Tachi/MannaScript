# Global search

One search box, on every page, that finds people (members, visitors, prospects, attenders, former and deceased) and households. Run it after polish-pass-2.md. No em dashes in any UI text.

## Where it lives

1. **Desktop:** a search field at the top of the sidebar, under the church name, reading "Search people and households". Clicking it, or pressing Ctrl+K (Cmd+K on a Mac), opens the search panel.
2. **Phone:** a search icon button in the top bar beside Menu. It opens the same panel full screen with the field focused.
3. **Keys:** Ctrl+K / Cmd+K opens it from anywhere, even inside a field. "/" keeps the job polish-pass-2 gave it (focus the page's own search); on a page with no search box, "/" opens global search instead. Escape closes it and returns focus to where it was.
4. Hidden entirely for users without `people.view`.

## What it matches

Starts searching at 2 characters, debounced about 150 ms. Case and accents don't matter.

- **People:** first, last, preferred and maiden name, and "first last" or "last, first" typed together; email; any phone number compared by digits only ("812-555-6113", "8125556113" and "555 6113" all match).
- **Households:** household name, street address, city, home phone (digits only).
- **Envelope number:** typing a number like "231" or "#231" also matches the giving unit's envelope, but only for users with `giving.view`. Never show amounts in results.
- Respect every existing permission and the same hidden-record rules the lists use. Soft-deleted rows never appear.

Add the `unaccent` and `pg_trgm` extensions in a migration (run as the database owner in `migrate`) with trigram indexes on the name and address columns, so it stays fast past a few thousand people. If adding an extension turns out to be a problem, plain ILIKE is acceptable for v1; note which in DECISIONS.md.

## Results

- Grouped in this order: **People**, then **Households**. Up to 8 per group, with "See all people matching ..." linking to the Members or Visitors list prefiltered, and the same for Households.
- Ranking inside a group: exact name match, then name starts with the term, then contains it, then phone/email/address matches. Members and visitors rank above former and deceased, which show a muted "Former" or "Deceased" label.
- **Person row:** initials avatar (or photo), full name with preferred name, a status chip (Member, Visitor, Prospect, Attender, Former, Deceased), household name, and the phone that matched or the main phone. Highlight the matched text.
- **Household row:** house icon, household name, the first names of the people in it, and the street address.
- Keyboard: arrow keys move, Enter opens, Ctrl/Cmd+Enter opens in a new tab. Mouse works the same.
- With an empty field, show "Recent": the last 8 people or households this user opened (kept per browser in localStorage, wrapped in try/catch, cleared on sign-out).
- No results: "No one matches "xyz"." plus two buttons, "Add a visitor" and "Add a member", each opening its normal dialog with the typed name already filled in. Only show the buttons the user's permissions allow.

## API

- `GET /api/v1/search?q=...&limit=8` returns `{ people: [...], households: [...], totals: { people, households } }`. Same permission checks as the page. Not audited (it is a read), but rate-limited like other API reads.
- Reuse the service layer: build `search()` in a new `src/lib/server/services/search.ts`, and have `searchPeopleBrief` in people.ts call it so the pickers (relationships, giving units, add to household, visit workers) get the same matching, including phone digits.
- Note for the later MCP pass: expose this as the `search` read tool.

## Checks

- Unit tests for phone digit matching, "last, first" order, accent-insensitive names, envelope matching with and without `giving.view`, and ranking order.
- Playwright: open with Ctrl+K and with the sidebar field; find a member by phone, a visitor by first name, a household by street; keyboard navigation and Enter; empty state buttons prefill the name; phone width at 400px opens full screen.
- A user without `people.view` sees no search box and the API returns 403.
- Clean build, full test suite passing.
- DECISIONS.md: "Global search covers people and households only; Ctrl/Cmd+K opens it (December 2026)."

## The MCP server (it already exists by the time this runs)

Point the MCP `search_people` tool at the new `search()` service so it gets the same matching (phone digits, "last, first", accents, ranking). Add a `search` read tool that returns people and households together, with the same permission checks. Update docs/MCP.md.

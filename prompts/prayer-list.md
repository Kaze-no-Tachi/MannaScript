# Prayer list, and the bridge to Without Ceasing

MannaScript keeps the church's prayer list: who it's for, who may see it, when it was answered, and the printed sheet for Wednesday prayer meeting. Without Ceasing (the separate prayer app in ../withoutceasing) stays the member's personal reminder app; its "churches" feature, deferred in its v1, is met by subscribing to a MannaScript church's list through the bridge in part 2. MannaScript is the one source of truth for church requests; Without Ceasing never keeps its own copy of a church list. Run after reports.md. No em dashes in any UI text.

## 1. The prayer list in MannaScript

**A request:** title (short, what is read aloud: "Sister Ruth Ames, surgery Tuesday"), details (optional, longer), category, linked people (optional, any number, from the church book), requested by (a person, or free text for someone outside the church), date, visibility, status.

- **Categories** (editable list in Settings, these by default): Sick, In the hospital, Shut-in, Unsaved, Bereaved, Military, Missionaries, Traveling, Expecting, Other.
- **Visibility,** chosen per request, default Members:
  - Pastor only (`pastoral.view`)
  - Leaders: pastor, deacons, staff (new permission `prayer.leaders`)
  - Members: anyone with `prayer.view`, and members connected through Without Ceasing (part 2)
  - Bulletin: may also be printed or read publicly
- **Health details need consent.** For Sick, In the hospital and Expecting, Members or Bulletin needs a ticked "They're okay with this being shared" box. Without it, the request stays at Leaders and the form says why.
- **Status:** Active, Answered (with an optional praise note and date), Closed (no longer needed). Members of the Shut-in, Military and Missionaries categories stay active until closed. Everything else gets a "Still needed?" review date 30 days out (a church setting): on that date it shows in the manager's review list, and one tap keeps it 30 more days, marks it answered, or closes it. Nothing closes itself.
- **Data:** `prayer_request`, `prayer_request_person` (links), `prayer_category`. Edits keep history; every create, change, approval and status change is audited. Soft delete only.

**Pages** (new sidebar group "Prayer", icon: hands or heart, after Visitation):
- **Prayer list** (`prayer.view`): active requests grouped by category, newest first, each with its people linked, age ("3 weeks"), and a quiet "Prayed" count from part 2. Filters: category, visibility, status. Sortable like every table.
- **Waiting for approval** (`prayer.manage`, a menu badge with the count): requests that came from visit reports, teachers' passes or Without Ceasing. Approve as is, edit then approve (set the visibility and category), or decline with a reason kept in history.
- **Review** (`prayer.manage`): requests past their "Still needed?" date.
- **Answered:** answered requests with their praise notes, by month.
- **Person and household pages** get a Prayer section: requests that name them, any status, filtered by what the viewer may see.

**Where requests come from:**
- The office or pastor, from the Prayer list or a person's page.
- A visit report (from a user, My visits, or a visit link) gets an optional "Prayer request" box; it lands in Waiting for approval, linked to the person visited.
- A teacher's pass (passes.md) gets "Add a prayer request" in My class, for their class only; it lands in Waiting for approval.
- Without Ceasing (part 2).

**The prayer sheet** (Typst PDF in the church's branding, and on screen): active Members and Bulletin requests grouped by category, titles only (details on a "with details" version for leaders), praise reports from the last two weeks at the top, the date and "Wednesday prayer meeting" or a title the church sets. A Bulletin-only version for the printed bulletin. Large print option.

**Permissions:** `prayer.view` (Members level), `prayer.leaders`, `prayer.manage` (add, edit, approve, close, set visibility). Pastor gets all three; Deacon gets view and leaders; Clerk gets view and manage; Member-level roles get view. Pastoral notes stay separate and never feed the prayer list.

**Coming soon:** if coming-soon.md has landed, remove the Soon flag from "Prayer list" and point it here.

## 2. The bridge to Without Ceasing

Build MannaScript's side only. A matching prompt for the Without Ceasing repo comes separately; write the contract into `docs/WITHOUT-CEASING.md` so that prompt can follow it exactly.

- **Off by default.** A church setting, "Share the prayer list with Without Ceasing" (`admin.settings`), turns it on. Off means every bridge endpoint answers 404.
- **Who can connect:** a living member or attender with an email on file. They start in Without Ceasing ("Add my church", entering the church's MannaScript address). Without Ceasing sends them to MannaScript's `/connect/prayer`, where they type their email; MannaScript emails a single-use, 15-minute link exactly as passes.md does (same identical answer whatever was typed, same rate limits). Opening it shows "Share Maranatha Baptist Church's prayer list with Without Ceasing for [Name]?" and, on yes, returns to Without Ceasing with a one-time code that Without Ceasing exchanges server to server for a **prayer token**: random, only its hash stored, scoped to this person and to the bridge alone, valid until revoked, never usable at `/mcp` or any other API.
- **What it can do:**
  - `GET /api/bridge/prayer`: active requests at Members visibility (never Leaders or Pastor only, never details marked for leaders), with id, title, details, category, date, status, answered note, and `updatedAt`; incremental with `?since=`. No linked people's ids, phones or addresses.
  - `POST /api/bridge/prayer/requests`: a new request from the member (title, details, category); it lands in Waiting for approval as "From Without Ceasing, [Name]", visibility Leaders until approved.
  - `POST /api/bridge/prayer/answers`: the member marks a church request answered with a note; it lands as a pending answer for `prayer.manage` to approve.
  - `POST /api/bridge/prayer/prayed`: counts only, `[{id, count, day}]`, summed per request per day. MannaScript stores daily totals per request, never which member prayed. The Prayer list shows "Prayed 14 times this week".
  - Rate-limited, audited with source `bridge` and the person.
- **Disconnecting:** the member can disconnect in Without Ceasing (which calls `DELETE /api/bridge/token`); in MannaScript a person's page and a "Connected apps" list (shared with the MCP's) show and revoke it. Removing a person from the church book, or the person dying or being dismissed, revokes it automatically.
- **Changes reach Without Ceasing** by its polling `?since=` on app open and its background refresh; no push from MannaScript in v1.

## Reports

Add Prayer requests as a custom report subject (reports.md), with the same visibility rules per row: a request the viewer can't see never appears, and Pastor-only requests are never a report row through sharing. Add an "Answered prayer" standard report under Outreach: answered requests and praise notes by month.

## The MCP server

Read tool `list_prayer_requests` (respects visibility exactly as the pages do; Pastor only never through MCP). Write tool `add_prayer_request`, which always lands in Waiting for approval. No approve, close or visibility changes through MCP. Update docs/MCP.md.

## Checks

- Unit: visibility filtering for each permission; the health-consent rule; review dates and categories that never expire; prayed counts summed per day.
- Integration: approval queue from each source; a prayer token reads only Members-level requests and nothing else in MannaScript (403 on people, giving, `/mcp`); revoke stops it at once; dismissing a member revokes their token; bridge off means 404 everywhere.
- Playwright: add a request, approve one from a visit report, print the prayer sheet, mark answered with a praise note.
- Seed demo: 12 requests across categories, 3 waiting, 2 answered with praise notes.
- docs/PRD.md and DECISIONS.md: "MannaScript holds the church prayer list; Without Ceasing subscribes to it through a bridge and keeps only the member's personal list (December 2026)."

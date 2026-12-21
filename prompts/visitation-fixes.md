# Visitation fixes: anyone can be assigned, and sheet QR codes open without signing in

Two problems found on the live site after visitation-teams. No em dashes in any UI text.

## 1. Any member or attender can be assigned a visit

**What's wrong:** `listWorkers` in `src/lib/server/services/workers.ts` only returns people with the "Visitation worker" box ticked on their record, or people linked to a user with `visitation.log`. So the Assign picker shows almost nobody, and a church has to tick a box on each person before it can send them.

**Fix:**
- The assign picker (Follow-up, a person's page, Record a visit's "who went", the night sheet's team filter, Send visit link) searches **every living, non-deleted member and attender**, using the global search service (`search.ts`) if it has landed, otherwise `searchPeopleBrief`.
- People already marked as workers, and members of visitation teams, are listed first under "Visitation workers"; everyone else comes after under "Everyone", type-ahead.
- Assigning someone who is not yet a worker ticks `visitation_worker` on their record in the same transaction (audited), so they show at the top next time. Visitors and prospects are never offered as workers.
- Teams stay assignable as before.
- **The "Visitation worker" setting is one click, not a section.**
  - Remove the collapsed "Visitation" section from the Edit page (`PersonForm.svelte`).
  - On the person's page, put a "Visitation worker" switch in the Visits card header. It saves the moment it is flipped (audited, with a short "Saved" confirmation) and needs `people.edit`.
  - On the Edit page, the same setting is a single checkbox at the end of the "Church status" group. The two optional fields ("Phone for visitation", "Email for visitation", blank uses their own) appear right under it only while it is ticked.
  - It stays a way to put someone at the top of the assign list ahead of time.

## 2. The QR code on every printed visit sheet works without signing in

**What's wrong:** `stopUrl()` in `visitSheets.ts` points every sheet's QR at `/visits/mine?stop=...`, which needs a sign-in. Only sheets printed straight from "Send visit link" get a public `/v/<token>` QR. The church expects a worker to scan the sheet on any phone and report the visit.

**Fix:** every sheet MannaScript prints carries a QR to a visit link, whichever page it was printed from (Follow-up, Night sheet, Send visit link, a person's page).

- **At print time,** for each assignee on the sheets being printed (a person, or a team's leader standing in for the team), reuse that person's active visit link if it already covers those stops, otherwise create one exactly as `createVisitLink` does: random token, only the hash stored, audited, expiring at 11:59 pm on the visitation night in church time by default.
- **Unassigned stops** get a link of their own with no worker (make `visit_link.worker_person_id` nullable in a migration). Its report form asks "Your name" (required) and stores it on the pending report.
- **The print dialog** gets one line: "QR codes work until [Thursday, 11:59 pm]" with a date and time control to change it (7 days at most, same rule as visit links). Print it in small type under each QR too.
- **What the public page shows** stays exactly what visit links already show: the stops on that link, with name, address, phone, reason and the next step, plus the report form. Never pastoral notes, the last visit's note, giving, or any link into the rest of MannaScript. Same noindex, no-store, no-referrer headers and per-address rate limit.
- **Reports from a sheet land as pending** for the leader's approval, the same as visit-link reports.
- **A signed-in user** who opens a `/v/` link sees a small "Open in My visits" link at the top, which goes to the full stop with notes. Signed-out users see nothing of the kind.
- **Revoking:** the Send visit link page lists the links printing made ("Printed sheets, Thursday") so a leader can revoke them if a sheet is lost.
- Remove `stopUrl()` and anything that still prints a `/visits/mine` QR. My visits itself is unchanged.

## Checks

- Unit tests: picker search returns members and attenders who are not workers, never visitors, prospects, deceased or deleted; assigning a non-worker marks them a worker; link reuse versus new link at print; unassigned stop link needs a name on the report.
- Playwright: print sheets from Follow-up, read the QR text from the PDF, open it in a signed-out browser context, see the stop, submit a report, see it pending for the leader; the link 404s after its expiry and after revoke.
- Security check: a printed link shows only its own stops, and no response from `/v/` contains a pastoral note or a giving figure.
- DECISIONS.md: "Every printed visit sheet's QR is a visit link that works without signing in until the visitation night ends; any member or attender can be assigned a visit (December 2026)."

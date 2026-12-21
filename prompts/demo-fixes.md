# Prompt: demo fixes (spiritual records, baptism, adding people to a household)

Read CLAUDE.md first. These came from walking through the live demo. Work on `main` after PR #1 (`fix/review-four`) is merged. Commit each part, keep the permission matrix and all tests green, and update docs/PROGRESS.md.

## 1. Edit and delete spiritual records

The API already has `PATCH` and `DELETE` on `/api/v1/spiritual-records/[id]` (`updateSpiritual`, `deleteSpiritual`), but the pages give no way to use them.

- On the member page's Spiritual records section and on the Spiritual records list, each salvation and baptism row gets **Edit** and **Delete** for users with spiritual.edit.
- **Edit** opens the same fields as recording it (in the Record an event dialog, prefilled): date, place or church, by whom, notes.
- **Delete** asks for confirmation, naming the record ("Delete Caleb Demoford's baptism, March 3, 1985?"). The audit row keeps the full deleted record so it can be traced.
  - If the record is linked elsewhere (a visit marked Saved that created it, or a received-by-experience-and-baptism entry), say so in the confirmation. Delete only the spiritual record, and clear the link on the visit.
- Tests: edit and delete work for spiritual.edit, are refused for everyone else, and write audit rows; the visit link clears.

## 2. Remove "needs baptism here" entirely

The church's rule: a person is baptized or not. There is no rebaptism and no "accepted" or "not accepted" baptism from another church.

- **A baptism record** is date, church (this church or the name of another), baptized by, and notes. Remove the "accepted (a church of like faith) / needs baptism here" choice everywhere: Record an event, the add-person form, the join page, imports, and the visitor cards.
- **Remove** the Needs baptism report and its API route (`/api/v1/reports/needs-baptism`), the dashboard card, the menu badge count for it in `navCounts.ts`, and any filter or column on the Members and Spiritual records lists.
- **Keep** the useful part of the badge: members received by experience and baptism who have no baptism record at all. That is missing data, not a rebaptism question. Rename it "Baptism not recorded".
- **Migration:** drop the `accepted` column (and anything that exists only for it). Existing baptism records stay, with their church name.
- Update the seed data, tests, docs/PRD.md and BRAND.md wherever "needs baptism here" appears. Record the change in docs/DECISIONS.md: "No rebaptism; a baptism at another church is just a baptism record with that church's name (December 2026)."

## 3. Add an existing person to a household

Today "Add a person" on a household page only creates a new person (`/members/new?household=`). Make it easy to bring someone who's already in MannaScript into the household.

- Clicking "Add a person" on the household page opens a dialog with two choices:
  - **Someone already in MannaScript:** search by name, type-ahead, showing each match's current household and status.
  - **Someone new:** the current form.
- **Existing person:**
  - Pick their relationship to the head of household (spouse, child, parent, other), then **Move into this household**.
  - If they're in another household, say so plainly: "Moves Benjamin from the Smith household. His old household keeps its history."
  - If that move would leave the old household empty, ask whether to keep or archive it.
  - Use the existing move logic (the same one as "Move to another household" on the person page), so history, giving units and audit rows behave the same.
- **On the person page,** "Move to another household" gets the same type-ahead search for the target household, with a "Start a new household" option.
- Tests: move an existing person in, including from a household that becomes empty; permissions (people.edit only); audit rows; the household's member list and the person's page show the change.

## Done means

All three parts committed and pushed, the test suite green, and a short note of anything left out.

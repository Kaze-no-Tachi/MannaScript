# Prompt: one-off gifts, and giving actions from member and household pages

Paste everything below the line into Claude Code at the root of this repository.

---

Two related changes. Finish and commit whatever milestone you are in first. Same working rules as before: tests first, whole suite green (`scripts/test.sh`, type check included), `docs/PROGRESS.md` updated, a commit per group below, every judgment call in `docs/DECISIONS.md`, no questions to me.

## G1. Record a single gift (not an offering)

Today every "Record a gift" button opens `StartBatch.svelte`, which creates a whole offering with counted totals. That is right for Sunday's plate, wrong for one check in the mail.

- Split the action in two, everywhere it appears:
  - **Record an offering**: what exists now (counted cash and checks, the entry screen, balance before close). Treasurer and Counter.
  - **Record a gift**: a short form for one gift. Treasurer only (`giving.entry`).
- The Record a gift form: giver (search by envelope number or name; pre-filled and locked when opened from a giving unit, member or household page), date (default today), an amount per fund (same funds and order as offering entry), check number (a check number means Check, none means Cash; "Other" behind a small link), optional note. One gift per save, then "Saved. Record another?" keeps the form open with the giver cleared.
- A single gift is not part of any offering. Offerings are tied to the service the plate was taken in; a gift that came in by mail or was handed to the Treasurer mid-week has no offering (`batch_id` stays null, like imported history and noncash gifts).
- It counts toward totals as soon as it is saved (the existing `COUNTED` rule already treats a gift with no offering as counted).
- Corrections work like imported gifts: no edit or delete; the Treasurer uses "Correct", which needs a written reason and voids the gift (kept, excluded from totals and statements, one audit row), then records the right amount.
- Show these gifts with "Direct" in the Offering column on the giving unit page, and add a "Gifts outside offerings" list (date range filter, totals by cash, check and other, check numbers) under the Offerings tab, so the Treasurer can match them to bank deposits. It is a report only; nothing has to be closed.
- Noncash gifts keep their own form; quid pro quo handling from P2 applies to Record a gift exactly as to offering entry, including the receipt at the time of the gift.
- Tests: a single gift creates no offering and counts in totals immediately; it appears on the giving unit page as Direct and in the Gifts outside offerings list; it can be voided only by the Treasurer with a reason; a Counter cannot use Record a gift; one audit row per gift.

## G2. A Giving panel on member and household pages

From a member or household page, a user with giving permission should be able to do most giving work without going to the Giving section.

- On the member page and the household page, add a **Giving** panel, shown only with `giving.view` (nothing about giving reaches anyone else, same rule as now; the existing permission tests must still pass and must cover the panel):
  - The giving unit this person or household gives through, with envelope number. A person in a household unit shows the household's unit; a person with their own unit shows theirs.
  - This year: total by fund, pending (open offering) amount, last gift date, and faith promise progress when there is a commitment.
  - The last five gifts, with a link to the full giving unit page.
- Actions in the panel (each needs the same permission it needs on the giving unit page):
  - **Record a gift** (G1 form, giver pre-filled)
  - **Noncash gift**
  - **Statement** (G3)
  - **New envelope number**
  - **Faith promise** (set or change this year's commitment)
- If there is no giving unit yet: a **Set up giving** action (`giving.edit`) that creates a household unit (from a household page, or a member in a household) or an individual unit, with an envelope number suggested as the next free one. On a member page inside a household, ask "Give as the household" (default) or "Give individually".
- The panel and the giving unit page must use the same services, so totals always agree.

## G3. A statement for one giver, any time

The year-end run exists; people also ask for a statement mid-year (a loan, a question at tax time, a family change).

- From the Giving panel and the giving unit page: **Statement** opens a choice of the calendar year (default: last year in January through April, otherwise this year) or a custom date range. Preview first, then **Issue**.
- Issuing makes the same PDF as the year-end run (same acknowledgment wording, same rules: deductible funds only, noncash described without a value, quid pro quo disclosures), recorded as a statement run of one with its date range, so it can be reprinted exactly as issued and shows in the statement history on the giving unit.
- A statement for less than a full year is titled "Contribution statement for <start> to <end>" so it is not mistaken for the year-end statement; only counted gifts are included (closed offerings, direct gifts and imported history), and if the range includes pending gifts the preview says how many are left out.
- Email it when the unit has an email address and email is set up; otherwise download or print. Audit row for every issue and every email.
- Tests: single-unit statements match the year-end run's numbers for the same year; custom ranges include exactly the gifts in range; pending gifts are excluded and counted in the preview message; reprint returns the identical PDF; roles without `giving.view` cannot reach any of it.

## Playwright

- The Treasurer opens a member, records a one-off check from the Giving panel, sees it in this year's total right away and in the Gifts outside offerings list, then issues a statement for that member's household for this year and sees the gift on it.
- The Clerk opens the same member and sees no Giving panel.

## Done means

G1 to G3 done and committed, suite and `scripts/smoke.sh` green, and a short summary to me: what changed for the Treasurer, test counts, and any decisions I should look at.

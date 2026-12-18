# Phase 2 plan: giving entry

From `docs/PRD.md` ("Phase 2, giving entry: batch entry, year-end statements, faith promise"). Same working rules as phase 1: tests first, whole suite green, `docs/PROGRESS.md` updated and a commit after each milestone, judgment calls in `docs/DECISIONS.md`.

## P1. Batches and the counter's screen

- `giving_batch` table: date, service label, expected cash and check totals entered first, status (open, closed), opened by, closed by, optional second-counter sign-off, reopen reason. Contributions get a `batch_id` (phase 1 rows keep `batch_ref` only).
- Keyboard-first entry: envelope number, then amount per fund, then method (cash, check with check number, other). The name appears as soon as the envelope number is typed (the phase 1 envelope lookup). An anonymous line for loose cash and unidentified gifts.
- A batch closes only when its entries equal the counted cash and check totals. Optional second-counter sign-off before closing.
- Closed batches are locked. Reopening needs the Treasurer and a written reason, which goes in the audit log.
- Counters see only the open batch they are entering, never past giving (the phase 1 `giving.batch` permission). Treasurers see every batch.
- Deposit report per batch (cash and check totals, check list) as a PDF for the bank deposit slip.

Tests: a batch will not close until it balances; counters cannot read closed batches or any giving history; a reopen needs the Treasurer and a reason and writes one audit row; entries keep the envelope number in use on the batch date.

## P2. Noncash gifts and quid pro quo

- **Noncash gifts:** a description of the property and the date; the church assigns no value, and the statement describes the item only (IRC 170(f)(8)(B); Treas. Reg. 1.170A-13(f)). The treasurer can note the donor's own estimate as a range (under $500, $500 to $5,000, over $5,000). Above $500, a short note says the donor files **Form 8283**. Above $5,000, the note says the donor needs a qualified appraisal and **the church signs the Donee Acknowledgment in Form 8283 Section B (Part V)**, and that selling the item within three years means the church files **Form 8282**. One note on the gift and the giving unit page, not a separate feature.
- **Quid pro quo (IRC 6115):** a payment over $75 that is partly a gift and partly for goods or services (a banquet ticket, for example) records a good-faith estimate of the value received; the deductible part is the payment minus that value.
  - **Timing:** the disclosure is due when the payment is solicited or received, not only at year end. Recording such a gift offers a printable **receipt with the 6115 disclosure** right away (PDF), and the gift is also listed with the disclosure on the year-end statement.
  - **Insubstantial benefit exceptions (Rev. Proc. 90-12, amounts adjusted yearly):** no flag when the benefit is a low-cost article bearing the church's name or logo and the payment meets the minimum, or when the benefit is worth no more than 2% of the payment or the yearly cap, whichever is less. 2026 figures (Rev. Proc. 2025-32 as reported): low-cost article $13.90, minimum payment $69.50, cap $139.00 (2025: $13.60, $68.00, $136.00). Kept in a dated table in code; confirm against the Rev. Proc. text and update each year.
  - Intangible religious benefits never trigger the flag.

Tests: noncash gifts carry no amount into deductible totals; the Form 8283 note appears at the right ranges; a qualifying banquet gift is flagged, gets a receipt PDF with the disclosure, and appears on the statement; low-cost and 2% token cases are not flagged.

## P3. Year-end statements

- The year-end run shows the **January 31 target date** for mailing statements, with how many days remain.
- One run produces a statement for every giving unit with gifts in the year (PDF for printing, one combined file plus one per unit), and emails each unit that has an address on file when SMTP is set up. Quarterly statements optional.
- Each statement meets the written acknowledgment rules of IRC 170(f)(8): the church's name; the date and amount of each cash gift; a description (not a value) of each noncash gift; and the statement that no goods or services were provided other than intangible religious benefits, or a description and good-faith estimate of any that were (IRC 170(f)(8)(B); IRS Publication 1771). The wording is editable per church in settings, with that text as the default.
- Non-deductible funds stay off statements (phase 1 fund flag).
- Statement runs are logged in the audit log; a statement can be re-printed exactly as issued.

Tests: a statement lists every deductible gift and no non-deductible ones; the acknowledgment wording appears; noncash gifts show a description and no amount; a run is logged; giving roles only.

## P4. Faith promise

- Each giving unit's annual missions commitment, and progress against it on the giving unit page (the bar in the giving unit mockup) and in a faith promise report.

Tests: progress uses only gifts to the faith promise fund in the commitment year; only giving roles see commitments.

## P5. Cutover and polish

- Mid-year cutover from Servant Keeper: import year-to-date giving (phase 1 importer) so the year's statements still come from MannaScript alone. A cutover checklist in the README.
- Bulk envelope assignment for the new year (from OPEN-ITEMS).
- Permission matrix and audit coverage tests extended to every new route and page; Playwright: counter enters and balances a batch, treasurer closes it and runs year-end statements.

## Needs Jeremy

- The real Servant Keeper export (still open from phase 1) before Maranatha's cutover.
- A look at the default acknowledgment wording before any statement is mailed.

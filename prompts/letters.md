# Letters: print a letter to a person or a list

Churches mail letters: a first-time visitor letter, a "we missed you" letter, an invitation to a revival or special day. Build a letter feature on what exists: the letterhead in `templates/letter-of-transfer.typ`, the branding, `templates/labels.typ`, saved lists and custom reports, and the email system. No em dashes in any UI text or default letter wording.

## Letter templates

Settings, Letters (`admin.settings`, plus a new `letters.manage` for the pastor or office): a list of letter templates, each with a name, a body, a signature block, and whether it can also be emailed.

- **The body is plain text with a few paragraph and bold options** (no full word processor), and merge fields inserted from a menu, written as `{first_name}`:
  `{first_name}`, `{last_name}`, `{full_name}`, `{household_greeting}` ("Dear Caleb and Martha"), `{family_name}` ("The Demoford Family"), `{address_block}`, `{first_visit_date}`, `{last_attended}` (from attendance or the class roll), `{class_name}`, `{church_name}`, `{pastor_name}`, `{service_times}`, `{today}`, and `{note}` (the personal note typed when the letter is made). Only these; an unknown field shows as an error in the editor before saving, never on paper.
- **Event fields** for invitations: a template can ask for `{event_name}`, `{event_date}`, `{event_time}` and `{event_place}`; they're filled in once when the batch is made, not stored per person.
- **Signature:** a name and title ("Pastor John Smith"), and an optional signature image upload (PNG, stored as an asset, shown only on letters).
- **Preview** on the right as you type, with a sample person, rendered by the same Typst template that prints.
- **Starting templates** (editable, deletable, except Plain letter, which always exists), warm and short, one page:
  - **First-time visitor:** thanks them for visiting on `{first_visit_date}`, service times, an invitation to come again, `{note}`.
  - **We missed you:** for people who haven't been in a while, says they were missed (no guilt), service times, `{note}`.
  - **You're invited:** `{event_name}` on `{event_date}` at `{event_time}`, `{event_place}`, `{note}`.

## The letter itself

A new `templates/letter.typ`, built from the letter-of-transfer letterhead: logo and church name, address and phone at the top, the date, the address block positioned for a **#10 window envelope** (a setting can turn window placement off), the greeting, the body, the signature, and an optional P.S. line. US Letter, one page; if the body runs long it shrinks no type, it flows to a second page and the editor warns at about one page.

## Making letters

- **One person or household (the main way, not an afterthought):** a "Write a letter" button on person and household pages, and in the row menu on Visitors, Members and follow-up lists. It opens a modal:
  1. **Pick a template** as large tiles (First-time visitor, We missed you, You're invited, the church's own, and **Plain letter**: letterhead, greeting and signature with an empty body, for a one-off of any kind). The person's own facts show under each tile where they matter ("First visit: Dec 14").
  2. **Write:** the template's text, already merged for this person, in an editable box. Changes here apply to **this letter only** and never touch the template. A personal note field and the P.S. line under it. Event fields appear when the template has them.
  3. **Preview** beside it (stacked on a phone), the real Typst page, updating as they type.
  4. **Print** (opens the PDF), or **Email** when the template allows it and the person has an email. "Save as a new template" for wording worth reusing (`letters.manage`).
  The modal follows the Modal rules: closing after typing asks "Discard your changes?".
- **Many at once:** "Send a letter" on the Visitors list, Members list, any saved list, a custom report of people or households, the follow-up page's sections, and Sunday school's "Missing lately". Pick the template, one note for all (or none), choose **one letter per household** (default) or per person, and get **one PDF** with every letter, in address order, plus an optional matching **labels PDF** (Avery 5160) for envelopes without windows. People with no address are listed and left out, with a link to fix them.
- **Who can:** `letters.send` (new; given to Pastor, Clerk and Administrator by default). Letters only use what the sender may see: merge fields from areas they can't see print blank and the preview says so.

## Keeping a record

- Every letter made is logged: template, person or household, date, by whom, printed or emailed, and, for a one-off whose wording was changed, the final text (so it can be printed again exactly). It shows on the person's page under a new "Letters" line and counts as a contact for follow-up (a first-time visitor letter clears "Visitors not contacted in 7 days" the same way a call does).
- The PDF itself isn't stored; it can be made again from the log entry with the same template version and note.
- Template edits keep history so an old log entry knows which wording was sent.
- Audited like everything else.

## Optional nudges

- On Visitors: a filter "First visit, no letter yet" so the office can batch Monday's letters in one go.
- On the follow-up page: "Missed you" suggestions for members with no attendance in 4 weeks, when attendance data exists.

## The MCP server

Add `list_letter_templates` and `prepare_letters` (template, people or a saved list, an optional note), which returns a link to the PDF for a signed-in user to open; it never emails. Update docs/MCP.md.

## Checks

- Unit: every merge field with sample data and with missing data; household greeting for one adult, a couple, and a single parent with children; window placement within the #10 window bounds; an unknown field is rejected.
- Integration: a batch from a saved list makes one PDF with one letter per household; people without addresses are skipped and reported; logging and the follow-up contact credit; the email path attaches the PDF.
- Playwright: edit the first-time visitor template, print one letter from a visitor's page, batch "You're invited" from the Members list with labels.
- Render each starting template to a PNG for docs/letters/.
- DECISIONS.md: "Letters are templates with fixed merge fields, printed for #10 window envelopes, logged as a contact, and never stored as PDFs (December 2026)."

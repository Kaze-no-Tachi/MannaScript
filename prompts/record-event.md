# Prompt: one "Record an event" for salvation, baptism and membership

Read CLAUDE.md first. Run this after `prompts/ui-restyle.md` is finished, since both touch the member page. Build it in the restyled look. Commit when done and add a "Record an event" row to docs/PROGRESS.md.

## The problem

The member page has two ways to record something that happened to a person:

- "Record an event" (people.edit) only offers church book entries: received and dismissed.
- Salvation and baptism are behind a small "Add" button in the Spiritual records section (spiritual.edit), in a separate "Add a spiritual record" dialog.

The clerk thinks of all of these as things that happened to this person on a date, so they belong in one place. They also overlap. In a Baptist church the most common way in is "received by experience and baptism", which is a baptism and a membership vote together. Today that takes two dialogs, and the baptism is easy to forget.

## What to build

1. **One dialog.** "Record an event" asks "What happened" with grouped choices:
   - Spiritual: Saved, Baptized.
   - Received: by experience and baptism, by letter, by statement, restored.
   - Dismissed: by letter, death, exclusion, at own request.
   - Other: letter requested.

   Show a group only if the user may record it: Spiritual needs spiritual.edit, and the rest need people.edit. The button appears for anyone who has either permission. The server checks the permission for each record it writes, whatever the form sends.
2. **The fields follow the choice**, reusing what the two dialogs ask today:
   - Saved: date; place (service, visitation, home); led to the Lord by; notes.
   - Baptized: date; baptized at this church or another church. For another church, ask which church and whether it is accepted (a church of like faith) or needs baptism here; this is the existing logic. Then baptized by and notes.
   - Received or dismissed: date, business meeting date, church (for letters) and notes, as today.
3. **Received by experience and baptism records the baptism too.**
   - The dialog adds a Baptism section: the baptism date (defaulting to the received date, editable) and baptized by.
   - If the person has no salvation record, add an optional Salvation section: date and led to the Lord by. Leaving it blank is fine, and the dialog says so ("Leave blank if you don't know").
   - Saving writes the church book entry, the baptism record and, if given, the salvation record in one transaction, with one audit row for each. If anything fails, nothing is saved.
   - If the person already has a baptism at this church, don't create a second one. Show "Already baptized here on (date)" and link that record instead.
   - If the user has people.edit but not spiritual.edit, the received entry saves. The dialog explains in one line that the baptism still needs to be recorded by someone who keeps spiritual records, and the person appears on the existing "needs baptism" or clerk follow-up list. Never drop the entry silently.
4. **Received by letter or by statement with no baptism on file:** add an optional "Baptized at another church" section (church, accepted or needs baptism here). That way the "needs baptism here" check works from the day they join.
5. **Entry points.**
   - The Spiritual records section keeps a button in its header, but it opens this same dialog with Saved or Baptized preselected.
   - The Church book section's button opens it with nothing preselected.
   - "Letter of transfer" keeps opening it with Dismissed by letter preselected.
   - Delete the separate "Add a spiritual record" dialog and its code.
   - The Visitors page and a visitor's page use the same dialog. Visitors usually get Saved, Baptized or Received by experience and baptism.
6. **Where things show.** Nothing changes in display or visibility. Church book entries stay in the Church book section. Salvation and baptism stay in Spiritual records, visible only to spiritual.view. The church book line for "received by experience and baptism" may say "Baptism recorded" to people with spiritual.view, and nothing extra to anyone else.
7. **Visitation.** A Saved visit still writes the salvation record through the visit, as built in V1. Don't change that path. Both paths must respect the "no second salvation record" rule: a second profession is recorded as assurance, not as a second salvation.

## Tests

- Permission matrix:
  - a people.edit-only user can't create salvation or baptism records through the combined endpoint, even with a crafted request;
  - a spiritual.edit-only user can't create church book entries;
  - the button and groups show and hide correctly for each demo role.
- "Received by experience and baptism" creates all three records in one transaction. If you force a failure on the third write, nothing is saved.
- No duplicate baptism here, and no duplicate salvation.
- The people.edit-only path saves the entry and puts the person on the follow-up list.
- Received by letter with "Baptized at another church, needs baptism here" shows up on the needs-baptism list.
- Playwright: record "received by experience and baptism" as clerk@example.org and check both sections of the page. Screenshot the dialog in light and dark into `docs/screenshots/restyle/`.

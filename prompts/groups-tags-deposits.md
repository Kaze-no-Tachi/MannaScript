# Prompt: groups, tags and bank deposits

Read CLAUDE.md first. Run this after `prompts/navigation.md`. Work in three parts and commit after each. Add a table to docs/PROGRESS.md. Build in the restyled look with Lucide icons, in both themes.

## Part 1: Groups (classes, ministries, teams)

Today Sunday school has its own tables: `ss_class`, `ss_class_teacher` and `ss_enrollment`. Generalize them into groups, so a Sunday school class is one kind of group.

1. **Data.**
   - A `group` table: name, kind, description, meeting day and time (optional), active. Kinds: `class` (Sunday school), `ministry` (choir, nursery, ushers, bus, soul-winning), `committee`, `team`, `other`.
   - A `group_member` table: group, person, role in the group (leader, assistant, member; the church can rename these), and joined and left dates. When someone leaves, end-date the row instead of deleting it, so history stays.
   - Migrate the existing classes, teachers and enrollments into groups with kind `class`, keeping every row and every attendance record pointing at the same thing. Write the migration so it can be checked: counts before equal counts after, in a test.
2. **Permissions.**
   - Add `groups.view` and `groups.edit`, and give them to admin, pastor and clerk by default.
   - A leader of a group (a user linked to a person who leads it) can see and take attendance for their own groups. This is the same rule teachers have today, now for any group.
   - Superintendent keeps everything it has for classes.
   - Update the permission matrix.
3. **Pages.**
   - Groups list (filter by kind, search).
   - Group page with sections: About, Leaders, Members (add, remove with a date), Attendance (only for kinds that take it; classes do by default, and others can switch it on), and History.
   - The member and household pages get a Groups section listing the person's current groups.
4. **Actions on a group.** Print a roster (PDF, with photos as an option), copy emails, and export CSV. Group email sending comes later; don't build it now.
5. Sunday school pages keep working: their routes become filtered views of groups with kind `class`. Redirect any old URLs.

## Part 2: Tags

Free-form tags on people and households, for anything the church wants to find later: "shut-in", "needs a ride", "piano", "bus route 2", "VBS helper".

1. **Data.** A `tag` table (name, unique without regard to case or extra spaces; keep the name as first typed) and join tables `person_tag` and `household_tag`, which record who added the tag and when.
2. **Permissions.** Anyone with people.view sees tags. people.edit adds and removes them. Each change writes an audit row.
   - Tags are not private. Wherever tags are edited, show one line: "Everyone who can see people can see tags. Use pastoral notes for anything private."
   - Admins can rename or merge tags in Settings, for example merging "shutin" into "shut-in".
3. **Adding.** A tag field on person and household pages (a Tags section card) with type-ahead from existing tags; pressing Enter on a new word creates it.
   - On the Members, Visitors and Households lists, select rows with checkboxes, then choose Add tag or Remove tag for all of them at once.
4. **Search.**
   - The lists get a tag filter: pick one or more tags, choose all or any, combine with the existing filters. The filter lives in the URL, so it can be bookmarked.
   - Typing `#piano` in the global search, or the list search, filters by that tag.
   - A Tags page in Settings shows each tag with its count and links to the filtered list.
5. Tags appear as small pills on list rows and in the directory screen view, never in the printed directory unless the church turns that on.

## Part 3: Bank deposits

Group counted money into the deposits the treasurer actually takes to the bank, so the bank statement can be matched.

1. **Data.**
   - A `deposit` table: date, account name (free text, set in Settings), status (`open`, `deposited`), bank reference, and who made it.
   - Each closed offering and each direct gift (gift outside offerings) belongs to at most one deposit. Noncash gifts never go in a deposit.
2. **Flow.**
   - On Giving › Deposits, choose "Start a deposit". It lists everything counted and not yet deposited: closed offerings, each with its cash and check totals, and direct gifts. Tick what's going to the bank.
   - The page shows a currency count (cash), every check by number and amount, and the totals.
   - "Print deposit slip" makes a PDF listing the checks and cash total, in a layout that can be copied onto the bank's slip.
   - "Mark deposited" asks for the date and an optional bank reference, then locks the deposit.
3. **Corrections.**
   - A deposited deposit can't be changed. If a gift in it is later voided, the deposit shows the void as a difference to explain, with a note field.
   - Before a deposit is marked deposited, items can be moved in or out freely.
4. **Reports.** List deposits by month with totals, for matching against the bank statement. A "Not yet deposited" list feeds the badge planned in `prompts/navigation.md`.
5. **Permissions.** giving.batch (treasurer, counter as today) can build and print a deposit. Marking it deposited needs the treasurer role's giving.edit. Update the matrix.
6. Year-end statements and giving totals don't change. Deposits are about bank matching, not what counts toward giving.

## Tests

For each part: a migration test (groups), permission matrix updates, unit tests for tag matching (case, spaces, merge) and deposit totals (cash plus checks equals the sum of the items), and an integration test that an item can't be in two deposits. Add a Playwright path for each part, and save screenshots in light and dark to `docs/screenshots/`.

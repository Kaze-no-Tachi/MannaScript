# Prompt: grouped navigation, one Settings, icons and to-do counts

Read CLAUDE.md first. Run this after `prompts/ui-restyle.md` and `prompts/record-event.md`. Build it in the restyled look, in both themes. Commit when done and add a "Navigation" table to docs/PROGRESS.md.

## 1. Nested menus

The sidebar today is a flat list of 12 links (`src/lib/nav.ts`). Make it grouped sections that fold, like this:

- **Dashboard**
- **People**
  - Members
  - Visitors
  - Households (call it "Households" everywhere; families live here)
  - Directory
  - Groups (added by `prompts/groups-tags-deposits.md`; hide it until that exists)
- **Church book**
  - Church roll
  - Spiritual records
- **Visitation**
  - Visits and follow-up (the follow-up lists that are on the Visitors page and dashboard today)
  - Visitation night sheet
- **Giving**
  - Offerings
  - Gifts outside offerings
  - Statements
  - Faith promise
  - Funds
  - Deposits (added later; hide until it exists)
- **Reports**
- **Settings** (see 2)

Rules:

- Visibility comes from permissions, as it does today. A group only shows if at least one of its links shows. A group with a single visible link becomes a plain link, so a teacher doesn't get a folder with one thing in it.
- Folding:
  - The group holding the current page is always open.
  - Other groups remember open or closed in localStorage (wrapped in try/catch).
  - Folding is plain `<details>`/`<summary>` or buttons with `aria-expanded`, so it works without JavaScript and by keyboard.
- The group label is also a link to a short landing page that lists the group's pages with one line each (`/people`, `/church-book`, `/visitation`; `/giving` already exists). This way the top level is never a dead end.
- On narrow screens the same tree appears in the menu drawer.
- Keep sub-pages' own tabs (the giving layout, for example) working. The sidebar and the tabs must agree about what is "current".

## 2. One Settings

Today there are two: `/settings` (your own account: colors, large print, two-factor, export) and Administration (`/admin`: church, users, roles, fields, backups, audit), plus Import at the top level. Merge them into one **Settings** group:

- My account (everyone): colors, large print, two-factor, sign-in devices, export
- Church details (admin.settings)
- Users (admin.users)
- Roles and permissions (admin.users)
- Custom fields (admin.settings)
- Import (people.edit or giving.edit)
- Backups (admin.settings)
- Audit history (audit.view)

Move the routes under `/settings/...` and redirect every old URL (`/admin`, `/admin/*`, `/import`) permanently to its new place, so bookmarks keep working. "My account" opens from the user card at the bottom of the sidebar too. Remove "Administration" from the menu. Update the permission matrix test to the new routes. The old paths must still be covered by a redirect test, and no new route may be reachable without its permission.

## 3. Icons

- Use one icon set throughout: Lucide (`lucide-svelte`, ISC license), 20px, stroke 2, drawn in `currentColor`. Bundle only the icons used. No icon fonts and no outside requests.
- Every menu group and link gets an icon, for example: Dashboard home, People users, Members user-check, Visitors user-plus, Households house, Directory book-user, Groups users-round, Church book book-open, Spiritual records droplet, Visitation map-pin, Giving gift, Offerings layers, Gifts outside offerings mail, Statements file-text, Faith promise handshake, Funds piggy-bank, Deposits landmark, Reports bar-chart-3, Settings settings.
- The section-card icon tiles from the restyle use the same set and the same tint mapping in BRAND.md. Replace any hand-drawn SVG icons with Lucide where an equivalent exists.
- Buttons with a clear verb get a leading icon: Edit pencil, Record a gift plus, Statement file-text, Print printer, Void ban.
- Icons are decoration (`aria-hidden="true"`). The text label always stays: no icon-only buttons, except where an `aria-label` names the action and there's a visible tooltip.
- Write the icon list in BRAND.md so future pages pick from it.

## 4. To-do counts on the menu

Small count badges on menu links when something is waiting for that user. Show a count only to people who can act on it. Counts roll up: a folded group shows the total of its children.

| Link | Count | Who sees it |
| --- | --- | --- |
| Visitors | Visitors not visited within the church's follow-up days (the existing stale list) | people.view |
| Visits and follow-up | Visits assigned to me that are overdue | visitation.log |
| Spiritual records | People who need baptism here, and members received by experience and baptism with no baptism record | spiritual.view |
| Church roll | Membership entries waiting for a business meeting date, if that state exists; otherwise leave it out | people.edit |
| Offerings | Open offerings older than 2 days | giving.batch |
| Gifts outside offerings | Direct gifts not yet in a deposit (once Deposits exist) | giving.batch |
| Users | Users who must set up two-factor under the church policy and haven't | admin.users |
| Backups | The last off-site backup failed or is more than 2 days old (show "!" not a number) | admin.settings |

- Compute all counts in one server function, with one query per count, in the `(app)` layout load. Cache them per user for 60 seconds, and clear the cache when the user saves something that changes a count, so their own action updates the badge right away.
- The badge reads "3", and screen readers hear it as part of the link: "Visitors, 3 need a visit". Use the gold tint (`--gdb`/`--gd`) and keep it AA in both themes.
- The dashboard cards and the badges use the same functions, so the numbers always agree. Add a test for that.
- A zero shows nothing.

## Tests

- Navigation renders the right tree for each demo role (snapshot of link lists per role).
- Every old URL redirects. The permission matrix passes.
- Badges show the right counts for seeded data and hide for roles that can't act.
- Playwright screenshots of the sidebar for admin, treasurer, clerk and teacher, in light and dark, saved in `docs/screenshots/navigation/`.

# MannaScript brand

**Mark: the church book.** An open record book with one grain of manna (the gold dot) above the gutter.

**Tagline:** "The church book, kept for your generations." From Exodus 16:33: "Take a pot, and put an omer full of manna therein, and lay it up before the LORD, to be kept for your generations."

## Files

| File | Use |
| --- | --- |
| `logo-mark.svg` | Mark at 48 px and up (has the ruled lines) |
| `logo-mark-small.svg` | Mark under 48 px (heavier strokes, no ruled lines) |
| `favicon.svg` | Browser tab icon |
| `logo-lockup.svg` | Mark + wordmark on light backgrounds |
| `logo-lockup-dark.svg` | Mark + wordmark on deep ink |
| `tokens.json`, `tokens.css` | Colors, fonts, radii for the app |

The lockups set the wordmark as live text in Libre Caslon Text. Convert the text to outlines before sending a lockup to a printer.

## Wordmark

"Manna" upright in deep ink (#14304D), "Script" italic in ink blue (#1F4E79), Libre Caslon Text. One word, no space.

## Color rules

- Manna gold (#B07A1F) is for the logo dot and graphic marks only. It is too light for text; use gold text (#8A5E12) for small gold words in print. On the navy sidebar the dot is #D9A441.
- The app has two color sets, light and dark (`tokens.css`, `tokens.json`). Components use only the tokens; no color literals.
- `--pr` (brand blue in light, a lighter blue in dark) is the one action color. Status pills use the ok and warn pairs.
- Printing and PDFs are always light.
- Parchment is for printed pieces (statements, letters, directory), not app backgrounds.

## Section tints

Each kind of content has one tint pair, the same on every page (icon tiles, initials, pills):

| Tint | Pair | Content |
| --- | --- | --- |
| nv | `--nv` on `--nvb` | People and contact, households, giving |
| gn | `--gn` on `--gnb` | Membership and the church roll |
| gd | `--gd` on `--gdb` | Spiritual records (salvation, baptism) |
| rk | `--rk` on `--rkb` | Pastoral notes (locked); also danger |
| gy | `--gy` on `--gyb` | History, audit, settings |

## Type

- **Atkinson Hyperlegible Next** (SIL OFL, bundled as woff2 in `static/fonts`): the whole app UI. Body 17px, fields 18px, labels 16px bold.
- **Libre Caslon Text** (SIL OFL): the wordmark and printed output only.

Self-hosted installs bundle both fonts locally (no font requests to Google or any other host at runtime).

## Shapes

Cards 18px corners with a soft shadow and no border; header cards 22px; buttons 44px tall (38px small); fields 50px tall, filled, 12px corners.

## Icons

One set: **Lucide** (`@lucide/svelte`, ISC license), imported icon by icon from `src/lib/icons.ts` so only these are bundled. 20px (18px in buttons and sub-menus), stroke 2, `currentColor`. Icons are decoration (`aria-hidden`); the text label always stays.

| Name in `icons.ts` | Lucide icon | Used for |
| --- | --- | --- |
| home | house | Dashboard, households, church details |
| people | users | People group, family |
| person | user | A person, My account |
| userCheck | user-check | Members |
| userPlus | user-plus | Visitors |
| bookUser | book-user | Directory |
| usersRound | users-round | Groups |
| book | book-open | Church book, Sunday school |
| water | droplet | Spiritual records |
| walk, pin | map-pin | Visitation, addresses |
| gift | gift | Giving |
| layers | layers | Offerings |
| mail | mail | Gifts outside offerings, contact, email |
| doc | file-text | Statements, the visitation sheet, Statement buttons |
| heart | handshake | Faith promise |
| piggyBank | piggy-bank | Funds |
| landmark | landmark | Deposits |
| coins | coins | Giving sections and dialogs |
| chart | chart-column | Reports |
| gear | settings | Settings |
| idCard | id-card | Users |
| key | key-round | Roles and permissions |
| list | list | Lists, church roll, custom fields, follow-up |
| upload | upload | Import, export |
| database | database | Backups |
| scroll | scroll-text | Audit history |
| lock | lock | Pastoral notes (locked) |
| clock | clock | History, pending |
| calendar | calendar-days | Dates, birthdays |
| shield | shield-check | Two-factor sign-in |
| tag | tag | Tags |
| pencil | pencil | Edit buttons |
| plus | plus | Record a gift, add buttons |
| printer | printer | Print buttons |
| ban | ban | Void and correct |
| trash | trash-2 | Delete a record |
| check | check | Present on the class roll |
| graduation | graduation-cap | Promotion Sunday |

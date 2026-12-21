# Coming soon in the menu

Show the features we plan to build in the menu now, marked "Soon", so the church sees where MannaScript is going. Nothing behind them is built in this pass. No em dashes in any UI text.

## The planned items

Add these to `NAV_TREE` in `src/lib/nav.ts` with a new `soon: true` flag. Each gets a `blurb` (shown on landing pages) and a `summary` (two or three plain sentences for its Coming soon page). Use the permissions shown so people only see what they would be able to use.

**New group "Services and events"** (icon: calendar), placed after Church book:
| Label | Slug | Permissions | Summary for its page |
|---|---|---|---|
| Attendance | attendance | people.view, ss.class | Record who was at each service and class, by head count or by name. See who has been missing for several weeks so someone can reach out. Sunday school teachers take their own class roll. |
| Events | events | people.view | A church calendar of services, revival meetings, fellowships and special days. Events can publish to the church website through Tentmaker. |
| Check-in | check-in | people.view | Check children into nursery and classes with a printed name tag and a matching pickup tag for the parent. |

**People group:**
| Serving schedule | serving | people.view, groups.view | Who is serving in the nursery, as ushers, in music and on the sound board each week, with reminders sent ahead. |
| Prayer list | prayer | people.view | The church prayer list: requests, answers, and who has been prayed for. Members see the list through the member portal. |
| Member portal | portal | admin.settings | Members sign in on the church website (through Tentmaker) to see the directory, update their own address and phone, and see their giving. |

**Visitation group:**
| Bus ministry | bus | people.view, visitation.log | Bus routes, riders and Saturday visiting for each route, with each Sunday's rider count. |
| Plan a visitation night | plan | people.view | Pick the people who have not been visited in a while, grouped by area, and split them among the teams going out that night. |

**Giving group:**
| Missionaries | missionaries | giving.view | The missionaries the church supports: monthly support amounts, field, furlough dates and prayer letters, tied to faith promise. |

**Reports:** turn Reports into a group with two links: "Reports" (the existing page, now at the same `/reports`) and **Custom reports** (soon, slug `custom-reports`, permissions people.view, giving.view): "Build your own report from people, households, gifts, visits and spiritual records: choose filters and columns, then print, save as CSV or PDF, or print mailing labels. Share a report with a role."

**New group "Messages"** (icon: mail), before Settings:
| Email and text | messages | people.view | Send an email or text to a group, a class, a saved list or the whole church, with replies kept on each person's record. |

## How a Soon item behaves

1. **In the sidebar** the link is muted (secondary text color, not disabled-looking grey), and a small "Soon" pill sits where a count badge would go. The pill uses the outline style, never the filled count-badge color, so it can't be mistaken for "something needs attention". Screen readers hear "Attendance, coming soon".
2. **Clicking it** opens `/soon/<slug>` inside the normal layout: the item's icon and name, "Coming soon" under it, the summary, and "Back to the dashboard". No forms, no "notify me".
3. **Grouping rules in `visibleNav`:**
   - Soon links never count toward the "a group with one link becomes that link" rule, and never make an otherwise empty group visible unless every link in the group is soon (as with Services and events and Messages).
   - Soon links come after the real links in their group.
   - A group made only of soon links shows the Soon pill on the group heading too.
4. **Landing pages** (`/people`, `/visitation`, and so on) list soon items in their own "Coming soon" section under the real links.
5. **Never** shown in global search results, never in the MCP tools list, never counted in any badge.
6. **Church setting** in Settings, Church details: "Show coming soon features in the menu" (on by default, `admin.settings`). Off hides every soon link and every all-soon group, and `/soon/*` returns the normal 404.
7. **When a feature ships**, its prompt removes `soon: true` and the `/soon/<slug>` page; the URL then redirects to the real page. Write that as a note at the top of nav.ts.

## Docs

- docs/PRD.md: add each item above to the "Later" section with its summary, if it is not already there (Events and Member portal are Phase 6 Tentmaker work; Plan a visitation night is Phase 5).
- docs/DECISIONS.md: "Planned features show in the menu marked Soon, with a church setting to hide them (December 2026)."

## Checks

- Unit tests for `visibleNav`: soon links don't collapse a group, all-soon groups show, the setting hides them, permissions still apply.
- Playwright: the Soon pill renders and reads correctly to a screen reader; clicking opens the page; with the setting off, the links are gone and `/soon/attendance` is a 404.
- Clean build, full test suite passing.

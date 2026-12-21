# Prompt: MannaScript MCP server

Read CLAUDE.md first. This is a new feature: an MCP (Model Context Protocol) server, so a pastor or staff member can work with MannaScript from Claude or another MCP client ("who hasn't been visited in two weeks?", "record that we visited the Smiths tonight, not home", "what did the Demofords give to missions this year?"). Run it after the polish pass. Work in parts, commit each part, keep the permission matrix and tests green, and update docs/PROGRESS.md and docs/PRD.md (a new "MCP" section).

## Ground rules (don't relax these)

- **The MCP acts as the signed-in user,** with exactly that user's permissions, checked by the same service functions the pages use. No MCP-only shortcuts or wider queries. If a page wouldn't show it to that user, a tool won't return it.
- **Off by default, twice.** An administrator turns MCP on for the church (Settings › Church details › Integrations), and each user connects their own client. The setting explains in plain words that data a tool returns is sent to the AI service the user connects.
- **Never exposed in v1:**
  - pastoral notes (not even to the Pastor);
  - full exports and backups;
  - user, role and church settings administration;
  - imports;
  - any delete or void;
  - any write to money: no recording gifts, offerings or deposits.
- **Every tool call writes an audit row** with source `mcp`, the user, the tool name and the record ids touched (not the full response).

## Part 1: transport and sign-in

1. **The server.**
   - Use the official TypeScript SDK (`@modelcontextprotocol/sdk`), mounted in the SvelteKit app at `/mcp`, with the Streamable HTTP transport.
   - Return 404 when the church setting is off.
2. **Sign-in, OAuth 2.1 as the MCP authorization spec requires,** so it works as a remote connector in Claude:
   - authorization code with PKCE;
   - dynamic client registration;
   - the protected-resource and authorization-server metadata documents.

   The user signs in to MannaScript as normal on the consent screen, including two-factor. Look first at Better Auth's MCP/OAuth provider plugin; if it can't enforce our sign-in and two-factor flow (as happened with Google), build the minimum OAuth server yourself and record why in DECISIONS.md.
3. **Scopes:**
   - `mannascript:read`
   - `mannascript:write` (the write tools in Part 3)

   The consent screen lists in plain words what each allows.
4. **Tokens.**
   - Short-lived access tokens, refresh tokens, stored hashed.
   - Settings › My account › Connected apps lists each connected client with its last use, and a Disconnect button.
   - Administrators can see and disconnect any user's apps.
   - Disabling or deleting a user revokes all their tokens.
5. **Personal access token,** for local clients that can't do OAuth (Claude Code, scripts):
   - created under Connected apps, shown once, with a name, scopes and an expiry (90 days at most);
   - same permission rules and audit as OAuth.
6. **Safety.** Rate-limit per user and per token, cap result sizes (paginate), require HTTPS (refuse to run over plain HTTP except on localhost), and log refusals.

## Part 2: read tools (`mannascript:read`)

Each tool has a clear description, typed input (zod), and output as compact JSON plus a short text summary. Respect permissions per field: for example, omit spiritual status without spiritual.view, and return giving only with giving.view.

- `search_people`: name, phone, tag, status, household; returns ids, names, status, household.
- `get_person`: contact details, household, status, church book timeline, spiritual records (with spiritual.view), groups, tags, recent visits, and a giving summary (with giving.view). Never pastoral notes.
- `get_household`: members, address, phone, giving unit summary (with giving.view).
- `list_visitors`: the same filters as the Visitors page (not contacted, overdue, saved but not baptized, assigned to me).
- `my_visits`: my assigned stops (and my teams', once visitation teams exist).
- `birthdays_and_anniversaries`: for a month.
- `church_roll`: counts and a list for a date, with the received and dismissed breakdown, as on the Church roll page.
- `list_groups` and `get_group`: roster, leaders, recent attendance.
- `giving_summary` (giving.view): one giving unit or the whole church for a date range, by fund. Totals use the same counted-gift rules as reports.
- `fund_totals` (giving.view): by fund and month.
- `offerings_status` (giving.batch or giving.view): open offerings and deposits not yet made.
- `recent_changes`: the same restricted audit view the dashboard uses.

## Part 3: write tools (`mannascript:write`)

These are only the safe, everyday writes, each using the same service function as its page. Mark each with MCP tool annotations (read-only false, destructive false, idempotent where true) so clients ask the user before running them. Each returns what it changed, with a link to the record.

- `record_visit`: person or household, date, outcomes, who went, note, next step.
- `assign_follow_up`: a person to a worker or team, with a due date.
- `add_tag` / `remove_tag`: on a person or household.
- `add_person`: a new visitor with a household (people.edit). This does not receive members; that stays in the app.
- `record_spiritual_event`: saved or baptized (spiritual.edit), with the same duplicate rules as the app.

Nothing that deletes, voids, merges, moves money, or changes membership status.

## Part 4: help for the model

- A `church_overview` resource: church name, service times, funds, groups, visitation teams, and the current user's role and permissions, so the client knows what it may ask.
- Prompts: `weekly_follow_up` ("who needs a visit this week and why"), `visitation_night_plan` and `giving_report` (giving.view only).

## Tests

- **The permission matrix for every tool:** each demo role against each tool, so that, for example, the teacher can't read giving, and no role gets pastoral notes.
- **OAuth flow end to end with a test client:** PKCE, dynamic registration, the two-factor step, refresh, revoke.
- **Tokens stop working** when the church setting is off, the app is disconnected, or the user is disabled or deleted.
- **Audit rows** for every call.
- **Result size caps** are enforced.
- **Write tools** produce the same records and audit rows as the pages.
- Add a `docs/MCP.md` with setup steps for Claude (remote connector URL `https://<church address>/mcp`) and for a personal token, plus the tool list.

## Note

The MCP needs HTTPS, so Maranatha's instance needs its real domain and certificate before anyone connects to it.

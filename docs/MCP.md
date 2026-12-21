# MannaScript and AI assistants (MCP)

MannaScript can let an AI assistant such as Claude work with the church book for one person, as that person, with exactly their permissions. You might ask "who hasn't been visited in two weeks?", "record that we visited the Smiths tonight, not home", or "what did the Demofords give to missions this year?" (the last only if your role can see giving).

It uses the Model Context Protocol (MCP). It is **off** until an administrator turns it on, and then each person connects their own assistant.

## Before you start

- **HTTPS on the church's own address.** MCP refuses plain HTTP everywhere except on the computer running MannaScript (localhost). Maranatha's instance needs its real domain and certificate before anyone connects.
- **What leaves MannaScript.** Whatever a tool returns (names, addresses, visits, and giving for people who can see giving) is sent to the AI service the person connects. Turn MCP on only if the church is comfortable with that.
- **What is never available**, to anyone, even the pastor: pastoral notes, full exports and backups, user, role and church settings, imports, deleting or voiding anything, and recording money (gifts, offerings, deposits).

## Turning it on (administrator)

Settings › Church details › Integrations › tick **Allow AI assistants (MCP)**. The section shows the connector address:

```
https://<church address>/mcp
```

Turning it off again stops every connected app at once (they get "not found"); turning it back on lets them work again.

## Connecting Claude (remote connector)

1. In Claude, open Settings › Connectors › Add custom connector.
2. Name it (for example "MannaScript") and paste `https://<church address>/mcp`.
3. Claude opens MannaScript's sign-in. Sign in as usual (including the two-factor code if you use one).
4. The consent screen says what the app may do:
   - **Read** (`mannascript:read`): what your account can see.
   - **Write** (`mannascript:write`): everyday changes as you: record visits, assign follow-up, add or remove tags, add a visitor, record a salvation or baptism.
5. Choose **Allow**. Claude now lists MannaScript's tools. It asks you before running any tool that changes something.

The connection lasts until you disconnect it, or 30 days without use. Access tokens last an hour and renew themselves.

## Personal access token (Claude Code, scripts)

For clients that cannot sign in through a browser:

1. Settings › My account › Connected apps › **New personal access token**.
2. Give it a name, choose whether it may also make everyday changes, and how many days it works (at most 90).
3. Copy the token. It is shown only once.

Claude Code:

```
claude mcp add --transport http mannascript https://<church address>/mcp --header "Authorization: Bearer <token>"
```

Any MCP client: send `Authorization: Bearer <token>` with each request to `/mcp`.

## Seeing and ending connections

- **Your own:** Settings › My account › Connected apps lists each app with when it was last used. **Disconnect** ends it at once.
- **Anyone's (administrators):** Settings › Users › edit the person › Connected apps.
- Disabling or deleting a user ends all of their apps and tokens. Enabling the account again does not bring them back.

## Passes are not MCP credentials

Ushers' and teachers' passes (a phone signed in by an emailed link, see docs/SECURITY.md) never open MCP: `/mcp` refuses a pass device token like any unknown token, and no MCP tool creates, lists or revokes passes or pass devices.

## The audit log

Every tool call writes one audit row: the user, "(app name)" after their name, the tool, and the record ids it touched (never the answer itself). Calls refused for permissions, scope or rate limits are recorded too. Calls that read giving are hidden from people who cannot see giving, like other giving rows.

## Tools

Read (`mannascript:read`):

| Tool | What it returns | Needs |
| --- | --- | --- |
| `search_people` | People by name, phone, tag, status or household: ids, names, status, household | people.view |
| `get_person` | Contact details, household, status, church book timeline, groups, tags, the last 5 visits; spiritual records with spiritual.view; a giving summary with giving.view. Never pastoral notes | people.view, or a teacher for their own class |
| `get_household` | Members, address, phone; giving unit summary with giving.view. Never household notes | people.view |
| `list_visitors` | The Visitors page filters: not contacted, overdue, saved but not baptized, assigned to me | people.view, or a teacher for their own class |
| `my_visits` | Your assigned stops, and your teams' | visitation.log |
| `birthdays_and_anniversaries` | For a month | people.view |
| `church_roll` | Counts and the list for a date, with received and dismissed | people.view |
| `list_groups` | Ministries, committees, teams and visitation teams (never Sunday school classes) | groups.view or groups.edit |
| `get_group` | One group or class: roster, leaders, recent attendance | a groups or Sunday school permission (a teacher: their own class) |
| `list_classes` | Sunday school departments and classes: teachers, room, enrolled, last Sunday reported, and how many are not in a class | ss.view |
| `sunday_school_report` | One Sunday: per class and department, enrolled, present, visitors, Bibles and the class offering, with last week and the same Sunday last year; or the church totals for each Sunday in a range | ss.view |
| `giving_summary` | One giving unit or the whole church for a date range, by fund | giving.view |
| `fund_totals` | By fund and month | giving.view |
| `offerings_status` | Open offerings and deposits not yet made | giving.batch, giving.entry or giving.view |
| `recent_changes` | The dashboard's recent changes | people.view |
| `attendance_report` | Head counts for each service for a year: latest, 4-week and year averages, high and low, the same week last year, recent weeks, months, special meetings. Sunday school from the class reports | attendance.view |
| `list_reports` | The standard reports this user may open, by section (Church book, Outreach, Attendance, Giving, People), and their own and shared custom reports | people.view, giving.view, attendance.view or ss.view |
| `list_letter_templates` | The letter templates (Letters), with the merge fields each uses and whether it asks for an event | letters.send |
| `prepare_letters` | Gets letters ready from a template for some people or a saved list (one per household by default, with a note, P.S. and event details) and returns a link to the PDF and to matching labels, for you to open in MannaScript while signed in. Opening the PDF logs the letters on each person's page, as Print does in the app. People with no address are listed and left out. Never sends email | letters.send |
| `run_report` | One report by id, with an optional date range: its rows (at most 1,000), groups and totals. Columns the user can't see are left out exactly as on the Reports pages (giving without giving.view, salvation and baptism without spiritual.view), and the answer says how many. Running a report with giving in it is audited. No creating or sharing reports through MCP | each report's own rule |

Write (`mannascript:write`; the client asks you first):

| Tool | What it does | Needs |
| --- | --- | --- |
| `record_visit` | Records a visit: person or household, date, outcomes, who went (you, unless you say otherwise), note, next step. A Saved visit also records the salvation, as in the app | visitation.log |
| `assign_follow_up` | Assigns a person to a worker or team, with a due date | visitation.log |
| `add_tag`, `remove_tag` | On a person or household | people.edit |
| `add_person` | A new visitor with a household (never receives members) | people.edit |
| `record_spiritual_event` | Saved or baptized, through Record an event, with its duplicate rules | spiritual.edit |
| `record_service_count` | Enters or corrects one service's head count for a date (by service name, or a special meeting by name), as Record a count does; the old number stays in the history. Sunday school is read-only once classes have reported | attendance.record |

Class rolls and class reports are not written through MCP: teachers send those from My class (or a pass).

Tools a person cannot use are not listed for them; the service still checks every call. Long lists come in pages of up to 100 (`limit`, `offset`, `next_offset`).

Help for the assistant: the `church_overview` resource (church name, service times, funds, groups, visitation teams, and your role and permissions), and the prompts `weekly_follow_up`, `visitation_night_plan` and `giving_report` (giving.view only).

## Limits

- 120 tool calls a minute per token, 240 per person.
- One answer is at most 100,000 characters; long lists come in pages.
- Sign-in: 60 token requests a minute and 20 app registrations an hour from one address.

## For developers

- Endpoint: `POST /mcp` (Streamable HTTP, stateless, JSON responses).
- Discovery: `/.well-known/oauth-protected-resource/mcp` and `/.well-known/oauth-authorization-server`.
- OAuth 2.1: authorization code with PKCE (S256) at `/oauth/authorize`, `/oauth/token`, dynamic registration at `/oauth/register` (public clients; https or loopback return addresses), revocation at `/oauth/revoke`.
- Code: `src/lib/server/mcp/` (tokens, server, tools, help). Every tool calls the same service functions as the pages, with the user's own permissions.

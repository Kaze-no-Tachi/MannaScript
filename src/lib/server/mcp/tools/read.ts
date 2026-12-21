/**
 * MCP read tools (scope mannascript:read). Each one calls the same service functions the pages use, with
 * the signed-in user's Actor, so what a page would not show that user, a tool does not return. Results
 * are compact JSON; long lists are paged (limit up to 100, with next_offset). Pastoral notes are never read
 * here, for anyone; household notes are left out too (they hold gate codes and the like).
 */
import { error } from '@sveltejs/kit';
import { z } from 'zod';
import { can, type Actor } from '../../actor';
import { defineTool, type ToolDef } from '../define';
import { search } from '../../services/search';
import { listPeople, getPerson, type PersonRow } from '../../services/people';
import { getHousehold } from '../../services/households';
import { listVisitors, listVisits, VISITOR_FILTERS } from '../../services/visits';
import { myVisits } from '../../services/myVisits';
import { birthdaysAndAnniversaries, churchRoll, recentChanges } from '../../services/reports';
import { getGroup, listGroups, personGroups } from '../../services/groups';
import { fundReport, givingByFund } from '../../services/giving';
import { givingForHousehold, givingForPerson } from '../../services/givingPanel';
import { listBatches } from '../../services/batches';
import { undeposited } from '../../services/deposits';
import { tagsFor } from '../../services/tags';
import { STATUS_LABEL, today } from '../../services/common';
import { EVENT_LABEL } from '#lib/churchbook';
import { config } from '../../config';

const uuid = z.string().uuid();
const limit = z.number().int().min(1).max(100).default(25).describe('How many to return (1 to 100, default 25).');
const offset = z.number().int().min(0).default(0).describe('Skip this many (for the next page; use next_offset from the last answer).');
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

function page<T>(all: T[], lim: number, off: number) {
	const items = all.slice(off, off + lim);
	return { items, total: all.length, next_offset: off + lim < all.length ? off + lim : null };
}
const link = (path: string) => new URL(path, config.baseUrl).toString();
const statusLabel = (s: string) => (STATUS_LABEL as Record<string, string>)[s] ?? s;
const dollars = (cents: number) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const name = (p: { firstName: string; lastName: string; preferredName?: string | null }) => `${p.preferredName ?? p.firstName} ${p.lastName}`;

/** A person's giving summary, only with giving.view (the panel service checks it again). */
async function givingSummaryFor(a: Actor, personId: string | null, householdId: string | null) {
	if (!can(a, 'giving.view')) return undefined;
	const g = personId ? await givingForPerson(a, personId) : householdId ? await givingForHousehold(a, householdId) : null;
	if (!g?.giving) return null;
	const x = g.giving;
	return { unitId: x.unit.id, unit: x.unit.name, via: g.via, envelope: x.envelopeNumber, year: x.year, totalCents: x.totalCents, byFund: x.fundTotals.map((f) => ({ fund: f.fundName, cents: f.cents })), lastGiftDate: x.lastGiftDate };
}

export const READ_TOOLS: ToolDef[] = [
	defineTool({
		name: 'search_people',
		title: 'Search people',
		description:
			'Find people in the church book by name (first, last, preferred, "first last" or "last, first"), phone (any format), or email. Optionally narrow by status group, tag names, or household. Returns ids, names, status and household. Use get_person with an id for details.',
		scope: 'mannascript:read',
		requires: ['people.view'],
		input: {
			query: z.string().trim().max(100).optional().describe('Name, phone or email. Leave out to list by the other filters.'),
			status: z.enum(['roll', 'members', 'non_resident', 'attenders', 'visitors', 'prospects', 'nonmembers', 'former', 'all']).optional().describe('roll = members and non-resident members; visitors includes prospects; former = former members and deceased. Default: everyone.'),
			tags: z.array(z.string().max(60)).max(10).optional().describe('Tag names; a person must have all of them.'),
			householdId: uuid.optional().describe('Only people in this household.'),
			limit,
			offset
		},
		run: async ({ actor }, a) => {
			let rows: { id: string; name: string; status: string; household: string | null; householdId: string | null; phone: string | null }[];
			if (a.query && !a.status && !a.tags?.length && !a.householdId) {
				const r = await search(actor, a.query, 50);
				rows = r.people.map((p) => ({ id: p.id, name: p.fullName, status: statusLabel(p.status), household: p.householdName, householdId: null, phone: p.phone }));
			} else {
				// requires people.view, so this is always the full list (never the counters' names-only one).
				const list = (await listPeople(actor, { q: a.query || undefined, status: a.status ?? 'all', tags: a.tags?.join(','), tagMode: 'all' })) as PersonRow[];
				rows = list
					.filter((p) => !a.householdId || p.householdId === a.householdId)
					.map((p) => ({ id: p.id, name: name(p), status: statusLabel(p.status), household: p.householdName, householdId: p.householdId, phone: p.mobilePhone ?? p.homePhone }));
			}
			const pg = page(rows, a.limit, a.offset);
			return { summary: `${pg.total} ${pg.total === 1 ? 'person matches' : 'people match'}; showing ${pg.items.length}.`, data: pg, ids: pg.items.map((p) => p.id) };
		}
	}),

	defineTool({
		name: 'get_person',
		title: 'Get a person',
		description:
			'One person: contact details, household, status, church book timeline (received, dismissed), groups, tags and recent visits. Salvation and baptism records only if your role may see them; a giving summary only if your role includes giving. Pastoral notes are never available through MannaScript tools.',
		scope: 'mannascript:read',
		requires: ['people.view', 'people.class'],
		input: { personId: uuid.describe('The person id (from search_people).') },
		run: async ({ actor }, { personId }) => {
			const p = await getPerson(actor, personId);
			const per = p.person;
			const visits = (await listVisits(actor, personId)).slice(0, 5);
			const groups = await personGroups(actor, [personId]);
			const tags = can(actor, 'people.view') ? ((await tagsFor('person', [personId])).get(personId) ?? []).map((t) => t.name) : [];
			const giving = await givingSummaryFor(actor, personId, null);
			const data = {
				id: per.id,
				name: name(per),
				fullName: [per.firstName, per.middleName, per.lastName, per.suffix].filter(Boolean).join(' '),
				status: statusLabel(p.status),
				birthDate: per.birthDate,
				weddingDate: per.weddingDate,
				firstVisitDate: per.firstVisitDate,
				deceasedDate: per.deceasedDate,
				mobilePhone: per.mobilePhone,
				email: per.email,
				address: per.address1 ? [per.address1, per.address2, [per.city, per.state, per.postalCode].filter(Boolean).join(' ')].filter(Boolean) : p.household ? [p.household.address1, p.household.address2, [p.household.city, p.household.state, p.household.postalCode].filter(Boolean).join(' ')].filter(Boolean) : [],
				household: p.household ? { id: p.household.id, name: p.household.name, homePhone: p.household.homePhone, role: per.householdRole, others: p.householdMembers.map((m) => ({ id: m.id, name: m.name, relation: m.relation, status: statusLabel(m.status) })) } : null,
				followUp: per.followUpStep || per.followUpDue ? { nextStep: per.followUpStep, due: per.followUpDue } : null,
				churchBook: p.events.map((e) => ({ date: e.eventDate, event: EVENT_LABEL[e.type] ?? e.type, church: e.church })),
				...(p.spiritual ? { spiritual: p.spiritual.map((s) => ({ type: s.type, date: s.eventDate, place: s.place, byWhom: s.byWhom, elsewhere: s.elsewhere })) } : {}),
				groups: groups.map((g) => ({ id: g.id, name: g.name, role: g.role })),
				tags,
				recentVisits: visits.map((v) => ({ date: v.visitDate, outcomes: v.outcomes, workers: (v.workers as { name: string }[]).map((w) => w.name), note: v.note, nextStep: v.nextStep })),
				...(giving !== undefined ? { giving } : {}),
				link: link(`/members/${per.id}`)
			};
			return { summary: `${data.name}, ${data.status}.`, data, ids: [per.id] };
		}
	}),

	defineTool({
		name: 'get_household',
		title: 'Get a household',
		description: 'One household: its people, address and home phone, and a giving unit summary if your role includes giving.',
		scope: 'mannascript:read',
		requires: ['people.view'],
		input: { householdId: uuid.describe('The household id.') },
		run: async ({ actor }, { householdId }) => {
			const h = await getHousehold(actor, householdId);
			const giving = await givingSummaryFor(actor, null, householdId);
			const data = {
				id: h.id,
				name: h.name,
				address: [h.address1, h.address2, [h.city, h.state, h.postalCode].filter(Boolean).join(' ')].filter(Boolean),
				homePhone: h.homePhone,
				people: h.members.map((m) => ({ id: m.id, name: name(m), role: m.householdRole, status: statusLabel(m.status), birthDate: m.birthDate, mobilePhone: m.mobilePhone, email: m.email })),
				...(giving !== undefined ? { giving } : {}),
				link: link(`/households/${h.id}`)
			};
			return { summary: `${h.name}: ${h.members.length} ${h.members.length === 1 ? 'person' : 'people'}.`, data, ids: [h.id, ...h.members.map((m) => m.id)] };
		}
	}),

	defineTool({
		name: 'list_visitors',
		title: 'List visitors',
		description:
			'Visitors, prospects and attenders with their follow-up: who is assigned, the next step and when it is due, times visited and the last contact. Filters match the Visitors page: not_contacted (visitors and prospects never contacted; attenders are not included), overdue (next step past due), saved (saved but not yet baptized), stale (no contact in the church\'s set number of days, or `days`: visitors and prospects, and attenders only when they have a next step or were contacted before), mine (assigned to me or my visitation team).',
		scope: 'mannascript:read',
		requires: ['people.view', 'people.class'],
		input: {
			filter: z.enum(VISITOR_FILTERS).optional(),
			status: z.enum(['nonmembers', 'new', 'visitors', 'attenders', 'prospects']).optional().describe('Default nonmembers: visitors, prospects and attenders. new: visitors and prospects (the dashboard\'s "not contacted" card).'),
			days: z.number().int().min(1).max(365).optional().describe('For filter stale: days without contact.'),
			query: z.string().trim().max(100).optional(),
			limit,
			offset
		},
		run: async ({ actor }, a) => {
			const rows = await listVisitors(actor, { filter: a.filter, status: a.status, days: a.days, q: a.query });
			const pg = page(
				rows.map((r) => ({ id: r.id, name: name(r), status: statusLabel(r.status), household: r.householdName, phone: r.phone, firstVisit: r.firstVisitDate, timesVisited: r.timesVisited, lastContact: r.lastContactDate, lastOutcomes: r.lastContactOutcomes, assignedTo: r.assignedToName, nextStep: r.nextStep, due: r.nextStepDue, overdue: r.overdue, needsFollowUp: r.needsFollowUp, ...(can(actor, 'spiritual.view') ? { savedNotBaptized: r.savedNotBaptized } : {}) })),
				a.limit,
				a.offset
			);
			return { summary: `${pg.total} ${pg.total === 1 ? 'person' : 'people'}${a.filter ? ` (${a.filter.replace('_', ' ')})` : ''}; showing ${pg.items.length}.`, data: pg, ids: pg.items.map((r) => r.id) };
		}
	}),

	defineTool({
		name: 'my_visits',
		title: 'My visits',
		description: 'The stops assigned to me or to my visitation teams, grouped by household and by when they are due (overdue, tonight, this week, later), with address, phones and why. Salvation and baptism status only if your role may see them.',
		scope: 'mannascript:read',
		requires: ['visitation.log'],
		input: { limit, offset },
		run: async ({ actor }, a) => {
			const r = await myVisits(actor);
			const stops = r.stops.map((s) => ({
				due: s.due,
				when: s.bucket,
				team: s.assignedToTeam,
				names: s.names,
				people: s.people.map((p) => ({ id: p.personId, name: p.name, address: p.address, phones: p.phones, reason: p.reason, step: p.assignment, lastVisit: p.lastVisit, ...(p.spiritual ? { spiritual: p.spiritual } : {}) }))
			}));
			const pg = page(stops, a.limit, a.offset);
			return { summary: `${pg.total} ${pg.total === 1 ? 'stop' : 'stops'} assigned to you or your team.`, data: { today: r.today, ...pg }, ids: pg.items.flatMap((s) => s.people.map((p) => p.id)) };
		}
	}),

	defineTool({
		name: 'birthdays_and_anniversaries',
		title: 'Birthdays and anniversaries',
		description: 'Birthdays and wedding anniversaries in a month, for living members, attenders and visitors (not former members or the deceased).',
		scope: 'mannascript:read',
		requires: ['people.view'],
		input: { month: z.number().int().min(1).max(12).optional().describe('1 to 12. Default: this month.') },
		run: async ({ actor }, a) => {
			const r = await birthdaysAndAnniversaries(actor, a.month ?? new Date(today() + 'T12:00:00Z').getUTCMonth() + 1);
			return { summary: `${r.birthdays.length} birthdays and ${r.anniversaries.length} anniversaries.`, data: r, ids: r.birthdays.map((b) => b.id) };
		}
	}),

	defineTool({
		name: 'church_roll',
		title: 'Church roll',
		description: 'The church roll on a date (today by default): how many are on the roll, the breakdown by how they were received ("received by experience and baptism", "by letter", "by statement", "restored") and non-resident members, and the list of names (paged).',
		scope: 'mannascript:read',
		requires: ['people.view'],
		input: { asOf: date.optional().describe('YYYY-MM-DD. Default today.'), limit, offset },
		run: async ({ actor }, a) => {
			const r = await churchRoll(actor, a.asOf ?? today());
			const byHow: Record<string, number> = {};
			for (const p of r.people) byHow[EVENT_LABEL[p.receivedType] ?? p.receivedType] = (byHow[EVENT_LABEL[p.receivedType] ?? p.receivedType] ?? 0) + 1;
			const pg = page(r.people.map((p) => ({ id: p.id, name: p.name, household: p.householdName, nonResident: p.nonResident, received: EVENT_LABEL[p.receivedType] ?? p.receivedType, receivedDate: p.receivedDate })), a.limit, a.offset);
			return { summary: `${r.count} on the roll on ${r.asOf}.`, data: { asOf: r.asOf, count: r.count, nonResident: r.people.filter((p) => p.nonResident).length, byHowReceived: byHow, ...pg }, ids: pg.items.map((p) => p.id) };
		}
	}),

	defineTool({
		name: 'list_groups',
		title: 'List groups',
		description: 'Groups you can see: ministries, committees, teams and visitation teams, with leaders, member count and meeting time. Sunday school classes are not listed here: use list_classes.',
		scope: 'mannascript:read',
		requires: ['groups.view', 'groups.edit'],
		input: { kind: z.enum(['ministry', 'committee', 'team', 'visitation', 'other']).optional().describe('ministry, committee, team, visitation or other.'), query: z.string().trim().max(100).optional(), limit, offset },
		run: async ({ actor }, a) => {
			const rows = await listGroups(actor, { kind: a.kind, q: a.query });
			const pg = page(rows.map((g) => ({ id: g.id, name: g.name, kind: g.kind, active: g.active, leaders: g.leaders, members: g.members, meets: [g.meetingDay, g.meetingTime].filter(Boolean).join(' ') || null })), a.limit, a.offset);
			return { summary: `${pg.total} groups.`, data: pg, ids: pg.items.map((g) => g.id) };
		}
	}),

	defineTool({
		name: 'get_group',
		title: 'Get a group',
		description: 'One group: its leaders, roster and recent attendance (head counts for the last meetings recorded).',
		scope: 'mannascript:read',
		requires: ['groups.view', 'groups.edit', 'ss.view', 'ss.edit', 'ss.class'],
		input: { groupId: uuid },
		run: async ({ actor }, { groupId }) => {
			const g = await getGroup(actor, groupId);
			const person = (m: { personId: string | null; name: string; role: string; phone: string | null; email: string | null }) => ({ id: m.personId, name: m.name, role: g.roleLabels[m.role as keyof typeof g.roleLabels] ?? m.role, phone: m.phone, email: m.email });
			const data = { id: g.group.id, name: g.group.name, kind: g.kindLabel, leaders: g.leaders.map(person), members: g.members.map(person), attendance: g.attendance, link: link(`/groups/${g.group.id}`) };
			return { summary: `${g.group.name}: ${g.members.length} members, ${g.leaders.length} leaders.`, data, ids: [g.group.id, ...[...g.leaders, ...g.members].map((m) => m.personId).filter((x): x is string => Boolean(x))] };
		}
	}),

	defineTool({
		name: 'giving_summary',
		title: 'Giving summary',
		description:
			'Counted gifts by fund for a date range: the whole church, or one giver (a person or household, through their giving unit). Counts the same gifts the reports do: closed offerings and gifts outside offerings, never voided ones. Amounts are in cents.',
		scope: 'mannascript:read',
		requires: ['giving.view'],
		giving: true,
		input: {
			from: date.describe('Start date, YYYY-MM-DD.'),
			to: date.describe('End date, YYYY-MM-DD.'),
			personId: uuid.optional().describe("A person: their own giving unit, or else their household's."),
			householdId: uuid.optional(),
			unitId: uuid.optional().describe('A giving unit id.')
		},
		run: async ({ actor }, a) => {
			let unitId = a.unitId;
			if (!unitId && (a.personId || a.householdId)) {
				const g = a.personId ? await givingForPerson(actor, a.personId) : await givingForHousehold(actor, a.householdId!);
				if (!g.giving) error(404, 'This person or household has no giving record.');
				unitId = g.giving.unit.id;
			}
			const r = await givingByFund(actor, { from: a.from, to: a.to, unitId });
			return { summary: `${dollars(r.totalCents)} counted from ${r.from} to ${r.to}${unitId ? ' for this giver' : ' for the church'}.`, data: r, ids: unitId ? [unitId] : [] };
		}
	}),

	defineTool({
		name: 'fund_totals',
		title: 'Fund totals',
		description: 'Counted giving by fund and month for a year, with the prior year\'s total for each fund. Amounts are in cents; months run January to December.',
		scope: 'mannascript:read',
		requires: ['giving.view'],
		giving: true,
		input: { year: z.number().int().min(1900).max(2200).optional().describe('Default: this year.') },
		run: async ({ actor }, a) => {
			const r = await fundReport(actor, a.year ?? new Date(today() + 'T12:00:00Z').getUTCFullYear());
			const data = { year: r.year, funds: r.funds.map((f) => ({ fundId: f.fundId, fund: f.name, months: f.months, totalCents: f.totalCents, priorYearCents: f.priorYearCents })), months: r.months, totalCents: r.totalCents, priorYearCents: r.priorYearCents };
			return { summary: `${dollars(r.totalCents)} counted in ${r.year}.`, data, ids: [] };
		}
	}),

	defineTool({
		name: 'offerings_status',
		title: 'Offerings status',
		description: 'Offerings still open (not closed and counted yet), and money waiting for a bank deposit. Counters see only the offerings they opened.',
		scope: 'mannascript:read',
		requires: ['giving.batch', 'giving.entry', 'giving.view'],
		giving: true,
		input: {},
		run: async ({ actor }) => {
			const open = (await listBatches(actor)).filter((b) => b.status === 'open').map((b) => ({ id: b.id, date: b.batchDate, label: b.label, openedBy: b.openedByName, entries: b.entries, totalCents: b.totalCents, expectedCashCents: b.expectedCashCents, expectedCheckCents: b.expectedCheckCents }));
			const waiting = await undeposited(actor);
			const data = { openOfferings: open, notDeposited: { items: waiting.items.map((i) => ({ kind: i.kind, id: i.id, date: i.date, label: i.label })), totals: waiting.totals } };
			return { summary: `${open.length} open ${open.length === 1 ? 'offering' : 'offerings'}; ${waiting.items.length} ${waiting.items.length === 1 ? 'item' : 'items'} not yet deposited.`, data, ids: open.map((o) => o.id) };
		}
	}),

	defineTool({
		name: 'recent_changes',
		title: 'Recent changes',
		description: 'The latest changes to people, households and the church book, as the dashboard shows them: who changed what, and when.',
		scope: 'mannascript:read',
		requires: ['people.view'],
		input: { limit: z.number().int().min(1).max(50).default(15) },
		run: async ({ actor }, a) => {
			const rows = await recentChanges(actor, a.limit);
			return { summary: `${rows.length} recent changes.`, data: rows.map((r) => ({ at: r.at, by: r.userName, what: `${r.verb} ${r.name}`, link: r.href ? link(r.href) : null })), ids: [] };
		}
	})
];

/**
 * Help for the model (MCP Part 4): the church_overview resource, so a client knows what this user may ask,
 * and three prompts. Each reads through the same services as the app, with the user's own permissions.
 */
import { z } from 'zod';
import { can, canAny } from '../actor';
import { getChurch } from '../services/settings';
import { listFunds } from '../services/giving';
import { listGroups } from '../services/groups';
import { listTeams } from '../services/workers';
import { toolVisible, type PromptDef, type ResourceDef } from './define';
import { TOOLS } from './tools';

const churchOverview: ResourceDef = {
	name: 'church_overview',
	uri: 'mannascript://church/overview',
	title: 'Church overview',
	description: 'The church (name, service times), its funds, groups and visitation teams, and who you are in MannaScript: your roles, permissions and the tools you can use. Read this first.',
	read: async (ctx) => {
		const a = ctx.actor;
		const c = await getChurch();
		return {
			church: { name: c.name, city: c.city, state: c.state, serviceTimes: c.serviceTimes, pastor: c.pastorName || null },
			you: { name: a.name, roles: a.roleNames, permissions: [...a.perms].sort(), scopes: ctx.scopes },
			tools: TOOLS.filter((t) => toolVisible(t, ctx)).map((t) => t.name),
			// Each part only with the permission its page needs; never amounts.
			funds: canAny(a, 'giving.view', 'giving.batch', 'giving.entry') ? (await listFunds(a)).filter((f) => f.active).map((f) => ({ id: f.id, name: f.name, faithPromise: f.faithPromise })) : null,
			// Ministries, committees and teams; Sunday school classes are in list_classes.
			groups: canAny(a, 'groups.view', 'groups.edit') ? (await listGroups(a)).filter((g) => g.active).map((g) => ({ id: g.id, name: g.name, kind: g.kind, meets: [g.meetingDay, g.meetingTime].filter(Boolean).join(' ') || null })) : null,
			visitationTeams: canAny(a, 'visitation.log', 'people.view') ? (await listTeams(a)).map((t) => ({ id: t.id, name: t.name, members: t.members.map((m) => m.name) })) : null,
			notes: [
				'You act as this user, with only their permissions. Pastoral notes are never available here.',
				'Write tools change church records: describe the change and ask the user before calling one.',
				'Church book terms are used as written: received by experience and baptism, by letter, by statement, restored; dismissed by letter, death, exclusion, at own request.',
				...(can(a, 'giving.view') ? [] : ['Giving is not available to this user.'])
			]
		};
	}
};

export const RESOURCES: ResourceDef[] = [churchOverview];

const optionalText = z.string().optional();

export const PROMPTS: PromptDef[] = [
	{
		name: 'weekly_follow_up',
		title: 'Who needs a visit this week',
		description: 'Who needs a visit or a call this week, and why, grouped by who is assigned.',
		requires: ['people.view', 'visitation.log'],
		text: () =>
			[
				'Using MannaScript, tell me who needs a visit or a call this week and why.',
				'1. Call list_visitors with the "not contacted", "overdue" and "saved but not baptized" filters, and my_visits for what is assigned to me and my teams.',
				'2. For anyone unclear, call get_person for their last visit and next step.',
				'3. Group the answer by who is assigned (and "Nobody yet"), most overdue first. For each person give one line: name, why (first visit, overdue next step, saved but not baptized), and the due date.',
				'Do not change anything. If I ask to assign someone, use assign_follow_up after I confirm.'
			].join('\n')
	},
	{
		name: 'visitation_night_plan',
		title: 'Plan a visitation night',
		description: 'Plan tonight: the stops, grouped by area, split among the teams going out.',
		requires: ['visitation.log'],
		args: { teams: optionalText.describe('The teams or people going out tonight, if known.') },
		text: (args) =>
			[
				'Help me plan a visitation night with MannaScript.',
				'1. Read church_overview for the visitation teams.',
				'2. Call list_visitors (not contacted and overdue) and my_visits, then get_household for addresses where needed.',
				`3. Group the stops by area (city and ZIP), and split them among ${args.teams ? `these teams: ${args.teams}` : 'the teams going out'}, about the same number each, nearest stops together.`,
				'4. Give each team its list: name, address, phone, and why (first visit or the next step).',
				'Only suggest. Assign stops with assign_follow_up only after I confirm each change.'
			].join('\n')
	},
	{
		name: 'giving_report',
		title: 'Giving report',
		description: 'Giving by fund for a period, with the totals the reports use.',
		requires: ['giving.view'],
		args: { from: optionalText.describe('Start date, YYYY-MM-DD (default January 1 this year).'), to: optionalText.describe('End date, YYYY-MM-DD (default today).') },
		text: (args) =>
			[
				`Give me a giving report from MannaScript${args.from || args.to ? ` for ${args.from ?? 'the start of the year'} to ${args.to ?? 'today'}` : ' for this year so far'}.`,
				'1. Call giving_summary for the whole church for the period, and fund_totals for the months by fund.',
				'2. Call offerings_status for any offering still open or not yet deposited, and say so, since those are not final.',
				'3. Show a short table by fund with the total and the change from the same period last year when you can get it, then two or three plain sentences on what stands out.',
				'Never list what any one person or family gave unless I ask about them by name.'
			].join('\n')
	}
];

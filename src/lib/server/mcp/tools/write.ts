/**
 * MCP write tools (mannascript:write): only the safe, everyday changes, each through the same service
 * function its page uses, so the records and audit rows are the same as from the app. Nothing here
 * deletes, voids, merges, moves money, or changes membership status (add_person adds visitors only;
 * record_spiritual_event records salvation and baptism only, never a church book entry).
 */
import { error } from '@sveltejs/kit';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../../db';
import { createVisit, setFollowUp } from '../../services/visits';
import { addTag, removeTag } from '../../services/tags';
import { addPerson } from '../../services/addPerson';
import { recordEvent } from '../../services/churchbook';
import { tagKey } from '#lib/tags';
import { OUTCOMES } from '#lib/visitation';
import { defineTool, type ToolDef } from '../define';
import { origin } from '../tokens';

const id = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const personLink = (pid: string) => `${origin()}/members/${pid}`;
const householdLink = (hid: string) => `${origin()}/households/${hid}`;

async function personName(pid: string) {
	const [p] = await db
		.select({ first: schema.person.firstName, pref: schema.person.preferredName, last: schema.person.lastName })
		.from(schema.person)
		.where(and(eq(schema.person.id, pid), isNull(schema.person.deletedAt)));
	if (!p) error(404, 'No one in the church book has that id. Use search_people to find the person.');
	return `${p.pref ?? p.first} ${p.last}`;
}

async function householdName(hid: string) {
	const [h] = await db.select({ name: schema.household.name }).from(schema.household).where(and(eq(schema.household.id, hid), isNull(schema.household.deletedAt)));
	if (!h) error(404, 'No household has that id. Use search_people or get_household to find it.');
	return h.name;
}

/** A tag target: exactly one of a person or a household. */
async function target(args: { personId?: string; householdId?: string }) {
	if (Boolean(args.personId) === Boolean(args.householdId)) error(400, 'Give either personId or householdId (one of them).');
	if (args.personId) return { t: { kind: 'person' as const, id: args.personId }, name: await personName(args.personId), link: personLink(args.personId) };
	return { t: { kind: 'household' as const, id: args.householdId! }, name: await householdName(args.householdId!), link: householdLink(args.householdId!) };
}

const recordVisit = defineTool({
	name: 'record_visit',
	title: 'Record a visit',
	description:
		'Record a visit to a person or a household, as Record a visit in the app does: the date (default today), the outcomes, who went (default: you), a note, and an optional next step with a due date and who follows up. "saved" records the salvation for that person in the same step (for someone already saved it is a profession of assurance). Ask the user to confirm before calling.',
	scope: 'mannascript:write',
	requires: ['visitation.log'],
	write: { idempotent: false },
	input: {
		personId: id.optional().describe('The person visited (from search_people). Required when an outcome is "saved".'),
		householdId: id.optional().describe('Or the household visited, when no one person is meant.'),
		visitDate: day.optional().describe('YYYY-MM-DD; default today.'),
		outcomes: z.array(z.enum(OUTCOMES)).min(1).describe('One or more of: ' + OUTCOMES.join(', ')),
		whoWent: z
			.array(z.object({ personId: id.optional(), name: z.string().max(120).optional() }))
			.max(12)
			.optional()
			.describe('People who went: a personId from the church book or a name. Default: you.'),
		note: z.string().max(4000).optional(),
		nextStep: z.string().max(300).optional(),
		nextStepDue: day.optional(),
		assignee: z.string().max(80).optional().describe('Who follows up: "person:<id>" or "team:<id>".'),
		assurance: z.boolean().optional().describe('For "saved" when a salvation is already on file: true (the default) records a profession of assurance.')
	},
	run: async (ctx, a) => {
		const r = await createVisit(ctx.actor, {
			personId: a.personId,
			householdId: a.householdId,
			visitDate: a.visitDate,
			outcomes: a.outcomes,
			workers: a.whoWent ?? [],
			note: a.note,
			nextStep: a.nextStep,
			nextStepDue: a.nextStepDue,
			assignee: a.assignee,
			assurance: a.assurance,
			source: 'visitation_night'
		});
		const who = a.personId ? await personName(a.personId) : await householdName(a.householdId!);
		const link = a.personId ? personLink(a.personId) : householdLink(a.householdId!);
		return {
			summary: `Recorded a visit to ${who} on ${r.visit.visitDate}${r.salvation ? ', and the salvation' : ''}.`,
			data: { visitId: r.visit.id, visitDate: r.visit.visitDate, outcomes: r.visit.outcomes, salvationRecordId: r.salvation?.id ?? null },
			ids: [r.visit.id, a.personId ?? a.householdId!, ...(r.salvation ? [r.salvation.id] : [])],
			links: [link]
		};
	}
});

const assignFollowUp = defineTool({
	name: 'assign_follow_up',
	title: 'Assign follow-up',
	description:
		'Assign a person to a visitation worker or team to follow up, with an optional next step and due date, as Assign on the Visitors page does. Anyone assigned who is a member or attender becomes a visitation worker; visitors and prospects cannot be assigned. Running it again with the same values changes nothing.',
	scope: 'mannascript:write',
	requires: ['visitation.log'],
	write: { idempotent: true },
	input: {
		personId: id.describe('The person to follow up.'),
		assignee: z.string().max(80).describe('"person:<id>" for a worker or "team:<id>" for a visitation team.'),
		nextStep: z.string().max(300).optional(),
		nextStepDue: day.optional().describe('YYYY-MM-DD.')
	},
	run: async (ctx, a) => {
		const name = await personName(a.personId);
		const after = await setFollowUp(ctx.actor, a.personId, { assignee: a.assignee, nextStep: a.nextStep, nextStepDue: a.nextStepDue });
		return {
			summary: `${name} is assigned for follow-up${after.followUpDue ? `, due ${after.followUpDue}` : ''}.`,
			data: after,
			ids: [a.personId, ...[after.followUpPersonId, after.followUpTeamId].filter((x): x is string => Boolean(x))],
			links: [personLink(a.personId)]
		};
	}
});

const addTagTool = defineTool({
	name: 'add_tag',
	title: 'Add a tag',
	description: 'Add a tag to a person or a household. A new name creates the tag. Adding a tag that is already there changes nothing.',
	scope: 'mannascript:write',
	requires: ['people.edit'],
	write: { idempotent: true },
	input: { personId: id.optional(), householdId: id.optional(), name: z.string().min(1).max(60).describe('The tag, e.g. "piano".') },
	run: async (ctx, a) => {
		const tg = await target(a);
		const r = await addTag(ctx.actor, tg.t, { name: a.name });
		return {
			summary: r.added ? `Tagged ${tg.name} "${r.tag.name}".` : `${tg.name} already had the tag "${r.tag.name}".`,
			data: { tag: r.tag, added: r.added },
			ids: [tg.t.id, r.tag.id],
			links: [tg.link]
		};
	}
});

const removeTagTool = defineTool({
	name: 'remove_tag',
	title: 'Remove a tag',
	description: 'Remove a tag from a person or a household (the tag itself stays). Removing a tag that is not there changes nothing.',
	scope: 'mannascript:write',
	requires: ['people.edit'],
	write: { idempotent: true },
	input: { personId: id.optional(), householdId: id.optional(), name: z.string().min(1).max(60) },
	run: async (ctx, a) => {
		const tg = await target(a);
		const [tag] = await db.select().from(schema.tag).where(eq(schema.tag.nameKey, tagKey(a.name)));
		if (!tag) error(404, `No tag is named "${a.name}".`);
		let removed = true;
		try {
			await removeTag(ctx.actor, tg.t, tag.id);
		} catch (e) {
			if ((e as { status?: number }).status === 404) removed = false;
			else throw e;
		}
		return {
			summary: removed ? `Removed the tag "${tag.name}" from ${tg.name}.` : `${tg.name} did not have the tag "${tag.name}".`,
			data: { tag: { id: tag.id, name: tag.name }, removed },
			ids: [tg.t.id, tag.id],
			links: [tg.link]
		};
	}
});

const addPersonTool = defineTool({
	name: 'add_person',
	title: 'Add a visitor',
	description:
		'Add a new visitor, with a new household or into an existing one, as Add a person in the app does with "Visitor". This never receives a member: receiving into membership stays in the app. Search first (search_people) so the same person is not added twice. Ask the user to confirm before calling.',
	scope: 'mannascript:write',
	requires: ['people.edit'],
	write: { idempotent: false },
	input: {
		firstName: z.string().min(1).max(80),
		lastName: z.string().min(1).max(80),
		preferredName: z.string().max(80).optional(),
		mobilePhone: z.string().max(40).optional(),
		email: z.string().max(200).optional(),
		firstVisitDate: day.optional().describe('YYYY-MM-DD; default today.'),
		householdId: id.optional().describe('Add them to this existing household instead of a new one.'),
		householdRole: z.enum(['head', 'spouse', 'child', 'other']).optional().describe('Default: head of a new household, child in an existing one.'),
		newHousehold: z
			.object({
				name: z.string().max(120).optional(),
				address1: z.string().max(200).optional(),
				address2: z.string().max(200).optional(),
				city: z.string().max(100).optional(),
				state: z.string().max(40).optional(),
				postalCode: z.string().max(20).optional(),
				homePhone: z.string().max(40).optional()
			})
			.optional()
			.describe('Address for a new household (ignored with householdId).')
	},
	run: async (ctx, a) => {
		if (a.householdId) await householdName(a.householdId);
		const household = a.householdId
			? { mode: 'existing', id: a.householdId, role: a.householdRole ?? 'child' }
			: { mode: 'new', role: a.householdRole ?? 'head', ...(a.newHousehold ?? {}) };
		const r = await addPerson(ctx.actor, {
			firstName: a.firstName,
			lastName: a.lastName,
			preferredName: a.preferredName,
			mobilePhone: a.mobilePhone,
			email: a.email,
			firstVisitDate: a.firstVisitDate,
			household,
			joining: 'visitor'
		});
		return {
			summary: `Added ${a.preferredName ?? a.firstName} ${a.lastName} as a visitor${a.householdId ? ' to the household' : ' with a new household'}.`,
			data: { personId: r.person.id, householdId: r.householdId, status: 'visitor', firstVisitDate: r.person.firstVisitDate },
			ids: [r.person.id, ...(r.householdId ? [r.householdId] : [])],
			links: [personLink(r.person.id), ...(r.householdId ? [householdLink(r.householdId)] : [])]
		};
	}
});

const recordSpiritual = defineTool({
	name: 'record_spiritual_event',
	title: 'Record a salvation or baptism',
	description:
		'Record that a person was saved or baptized, as Record an event in the app does, with the same rules: one salvation per person (a second profession is a profession of assurance, recorded with record_visit), and one baptism at this church. A baptism at another church needs elsewhere true and the church in place. Ask the user to confirm before calling.',
	scope: 'mannascript:write',
	requires: ['spiritual.edit'],
	write: { idempotent: false },
	input: {
		personId: id,
		kind: z.enum(['saved', 'baptized']),
		eventDate: day.describe('YYYY-MM-DD.'),
		place: z.string().max(200).optional().describe('Saved: where (a service, visitation, home). Baptized elsewhere: the church. Baptized here: default this church.'),
		byWhom: z.string().max(200).optional().describe('Who led them to the Lord, or who baptized them.'),
		elsewhere: z.boolean().optional().describe('Baptized at another church.'),
		notes: z.string().max(2000).optional()
	},
	run: async (ctx, a) => {
		const name = await personName(a.personId);
		const r = await recordEvent(ctx.actor, a.personId, { kind: a.kind, eventDate: a.eventDate, place: a.place, byWhom: a.byWhom, elsewhere: a.kind === 'baptized' ? a.elsewhere : undefined, notes: a.notes });
		const rec = r.salvation ?? r.baptism;
		return {
			summary: a.kind === 'saved' ? `Recorded that ${name} was saved on ${a.eventDate}.` : `Recorded ${name}'s baptism${a.elsewhere ? ' at another church' : ''} on ${a.eventDate}.`,
			data: { recordId: rec?.id ?? null, type: rec?.type ?? null, eventDate: rec?.eventDate ?? null, place: rec?.place ?? null, elsewhere: rec?.elsewhere ?? false },
			ids: [a.personId, ...(rec ? [rec.id] : [])],
			links: [`${personLink(a.personId)}#spiritual`]
		};
	}
});

export const WRITE_TOOLS: ToolDef[] = [recordVisit, assignFollowUp, addTagTool, removeTagTool, addPersonTool, recordSpiritual];

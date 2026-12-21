/**
 * Visitation records. Anyone who can see a person reads their visits; recording needs visitation.log.
 * A visit can be with one person or a whole household. Recording "Saved" writes the salvation record in
 * the same transaction (never a second one: for someone already saved it is a profession of assurance).
 * Each visit also sets the person's current follow-up (assignee, next step, due date).
 */
import { error } from '@sveltejs/kit';
import { and, desc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema, type Q } from '../db';
import { audit } from '../audit';
import { splitTagSearch, parseTagParam } from '#lib/tags';
import { tagFilterSql, tagsFor } from './tags';
import { classPersonIds, requireAny, requirePersonVisible, type Actor } from '../actor';
import { baptismStatusSql, isoDate, optDate, optText, statusSql, today } from './common';
import { OUTCOMES, SOURCES } from '#lib/visitation';
import { assigneeNames, checkAssignee, ensureWorker, myPersonId, myTeamIds, parseAssignee } from './workers';
import { noteAssignments } from '../email/digests';

/** An assignee as forms send it: "person:<id>", "team:<id>", or empty for nobody. */
const assigneeField = z.preprocess((v) => (v === '' ? null : v), z.string().max(80).nullable().optional());

const workerSchema = z.object({ userId: z.string().optional(), personId: z.string().uuid().optional(), name: z.string().trim().max(120).optional() });

export const visitSchema = z
	.object({
		personId: z.string().uuid().optional(),
		householdId: z.string().uuid().optional(),
		visitDate: isoDate.optional(),
		outcomes: z.array(z.enum(OUTCOMES)).min(1, 'Tick at least one outcome.').max(OUTCOMES.length),
		workers: z.array(workerSchema).max(12).default([]),
		note: optText(4000),
		nextStep: optText(300),
		nextStepDue: optDate,
		/** Who follows up: a visitation worker or a team. */
		assignee: assigneeField,
		source: z.enum(SOURCES).default('visitation_night'),
		/** Saved: where (defaults to "Visitation") and who led them to the Lord (defaults to the first who went). */
		savedPlace: optText(200),
		ledBy: optText(120),
		/** Saved, for someone who already has a salvation record: is this a profession of assurance? */
		assurance: z.boolean().optional()
	})
	.refine((v) => v.personId || v.householdId, { message: 'Choose the person or household.', path: ['personId'] })
	.refine((v) => !v.outcomes.includes('saved') || v.personId, { message: 'Saved is recorded for one person. Choose the person.', path: ['personId'] });

/**
 * Who went: visitation workers (people), a user (resolved to their linked person when there is one), or
 * a name typed in. With nobody given, it is the user recording the visit.
 */
async function resolveWorkers(q: Q, actor: Actor, workers: z.infer<typeof workerSchema>[]) {
	const list = workers.length ? workers : [{ userId: actor.userId }];
	const userIds = list.map((w) => w.userId).filter((x): x is string => Boolean(x));
	const users = userIds.length ? await q.select({ id: schema.user.id, name: schema.user.name, personId: schema.user.personId }).from(schema.user).where(inArray(schema.user.id, userIds)) : [];
	const personIds = list.map((w) => w.personId).filter((x): x is string => Boolean(x));
	const people = personIds.length
		? await q.select({ id: schema.person.id, first: schema.person.firstName, pref: schema.person.preferredName, last: schema.person.lastName }).from(schema.person).where(and(inArray(schema.person.id, personIds), isNull(schema.person.deletedAt)))
		: [];
	// Members and attenders who go on a visit become visitation workers (shown first next time).
	for (const id of personIds) await ensureWorker(q, actor, id);
	return list.map((w) => {
		if (w.userId) {
			const u = users.find((x) => x.id === w.userId);
			if (!u) error(400, 'One of the people who went is not a user.');
			return { userId: u.id, personId: u.personId ?? null, name: u.name };
		}
		if (w.personId) {
			const p = people.find((x) => x.id === w.personId);
			if (!p) error(400, 'One of the people who went is not in the church book.');
			return { personId: p.id, name: `${p.pref ?? p.first} ${p.last}` };
		}
		if (!w.name) error(400, 'Give the name of each person who went.');
		return { personId: null, name: w.name };
	});
}

export async function createVisit(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'visitation.log');
	return db.transaction((tx) => createVisitIn(tx, a, input));
}

/** Records a visit inside the caller's transaction: Record a visit, and approving a visit link report. */
export async function createVisitIn(tx: Q, actor: Actor, input: unknown) {
	const a = requireAny(actor, 'visitation.log');
	const d = visitSchema.parse(input);
	{
		let personId: string | null = null;
		let householdId = d.householdId ?? null;
		if (d.personId) {
			const [p] = await tx.select().from(schema.person).where(and(eq(schema.person.id, d.personId), isNull(schema.person.deletedAt)));
			if (!p) error(404, 'Person not found.');
			personId = p.id;
			householdId = householdId ?? null;
		} else if (householdId) {
			const [h] = await tx.select({ id: schema.household.id }).from(schema.household).where(and(eq(schema.household.id, householdId), isNull(schema.household.deletedAt)));
			if (!h) error(404, 'Household not found.');
		}
		const assignee = parseAssignee(d.assignee) ?? { personId: null, teamId: null };
		await checkAssignee(tx, assignee, a);
		const workers = await resolveWorkers(tx, a, d.workers);
		const visitDate = d.visitDate ?? today();

		let salvation = null;
		let assurance: boolean | null = null;
		if (d.outcomes.includes('saved') && personId) {
			const [existing] = await tx
				.select({ id: schema.spiritualRecord.id })
				.from(schema.spiritualRecord)
				.where(and(eq(schema.spiritualRecord.personId, personId), eq(schema.spiritualRecord.type, 'salvation'), isNull(schema.spiritualRecord.deletedAt)));
			if (existing) {
				assurance = d.assurance ?? true;
			} else {
				[salvation] = await tx
					.insert(schema.spiritualRecord)
					.values({ personId, type: 'salvation', eventDate: visitDate, place: d.savedPlace ?? 'Visitation', byWhom: d.ledBy ?? workers[0]?.name ?? null })
					.returning();
				await audit(tx, a, { action: 'create', entity: 'spiritual_record', entityId: salvation.id, after: salvation, meta: { personId, fromVisit: true } });
			}
		}

		const [row] = await tx
			.insert(schema.visit)
			.values({
				personId,
				householdId: personId ? null : householdId,
				visitDate,
				outcomes: d.outcomes,
				workers,
				note: d.note,
				nextStep: d.nextStep,
				nextStepDue: d.nextStepDue,
				assignedPersonId: assignee.personId,
				assignedTeamId: assignee.teamId,
				source: d.source,
				assurance,
				salvationRecordId: salvation?.id ?? null,
				createdBy: a.userId
			})
			.returning();
		const followUp = { followUpPersonId: assignee.personId, followUpTeamId: assignee.teamId, followUpStep: d.nextStep ?? null, followUpDue: d.nextStepDue ?? null };
		const who = personId ? eq(schema.person.id, personId) : householdId ? and(eq(schema.person.householdId, householdId), isNull(schema.person.deletedAt), inArray(schema.person.householdRole, ['head', 'spouse'])) : null;
		let followed: string[] = [];
		if (who) {
			followed = (await tx.select({ id: schema.person.id, prev: schema.person.followUpPersonId }).from(schema.person).where(who)).filter((r) => r.prev !== assignee.personId).map((r) => r.id);
			await tx.update(schema.person).set(followUp).where(who);
		}
		// "You've been assigned a visit": only for a newly assigned worker, and not when you assigned yourself.
		await noteAssignments(tx, assignee.personId, followed, d.nextStep ?? null, a.personId);
		await audit(tx, a, { action: 'create', entity: 'visit', entityId: row.id, after: row, meta: { personId, householdId, followUp } });
		return { visit: row, salvation };
	}
}

export const visitPatchSchema = z.object({
	visitDate: isoDate.optional(),
	outcomes: z.array(z.enum(OUTCOMES)).min(1, 'Tick at least one outcome.').optional(),
	note: optText(4000),
	nextStep: optText(300),
	nextStepDue: optDate,
	assignee: assigneeField,
	source: z.enum(SOURCES).optional()
});

async function loadVisit(q: Q, id: string) {
	if (!z.string().uuid().safeParse(id).success) error(404, 'Visit not found.');
	const [v] = await q.select().from(schema.visit).where(and(eq(schema.visit.id, id), isNull(schema.visit.deletedAt)));
	if (!v) error(404, 'Visit not found.');
	return v;
}

export async function updateVisit(actor: Actor | null, id: string, input: unknown) {
	const a = requireAny(actor, 'visitation.log');
	return db.transaction(async (tx) => {
		const before = await loadVisit(tx, id);
		const d = visitPatchSchema.parse(input);
		if (d.outcomes && d.outcomes.includes('saved') !== before.outcomes.includes('saved')) {
			error(400, 'Saved cannot be added to or taken off a recorded visit. Record a new visit, or ask the clerk to correct the salvation record.');
		}
		const { assignee: raw, ...rest } = d;
		const assignee = parseAssignee(raw);
		await checkAssignee(tx, assignee, a);
		const patch = { ...rest, ...(assignee ? { assignedPersonId: assignee.personId, assignedTeamId: assignee.teamId } : {}), updatedAt: new Date() };
		const [after] = await tx.update(schema.visit).set(patch).where(eq(schema.visit.id, id)).returning();
		await audit(tx, a, { action: 'update', entity: 'visit', entityId: id, before, after });
		return after;
	});
}

export async function deleteVisit(actor: Actor | null, id: string) {
	const a = requireAny(actor, 'visitation.log');
	return db.transaction(async (tx) => {
		const before = await loadVisit(tx, id);
		const [after] = await tx.update(schema.visit).set({ deletedAt: new Date() }).where(eq(schema.visit.id, id)).returning();
		await audit(tx, a, { action: 'delete', entity: 'visit', entityId: id, before, after });
		return { ok: true };
	});
}

/** A person's visits, and visits to their household, newest first. */
export async function listVisits(actor: Actor | null, personId: string) {
	await requirePersonVisible(actor, personId);
	const [p] = await db.select({ householdId: schema.person.householdId }).from(schema.person).where(eq(schema.person.id, personId));
	const rows = await db
		.select()
		.from(schema.visit)
		// Letters count as contacts but are not visits: they show under Letters on the person's page.
		.where(and(isNull(schema.visit.deletedAt), ne(schema.visit.source, 'letter'), p?.householdId ? or(eq(schema.visit.personId, personId), eq(schema.visit.householdId, p.householdId)) : eq(schema.visit.personId, personId)))
		.orderBy(desc(schema.visit.visitDate), desc(schema.visit.createdAt));
	const names = await assigneeNames(
		db,
		[...new Set(rows.map((r) => r.assignedPersonId).filter((x): x is string => Boolean(x)))],
		[...new Set(rows.map((r) => r.assignedTeamId).filter((x): x is string => Boolean(x)))]
	);
	return rows.map((r) => ({ ...r, assignedToName: names.get(r.assignedPersonId ?? r.assignedTeamId ?? '') ?? null, householdVisit: r.personId === null }));
}

export const followUpSchema = z.object({
	assignee: assigneeField,
	nextStep: optText(300),
	nextStepDue: optDate
});

/** Assign (or change) a person's follow-up without recording a visit. */
export async function setFollowUp(actor: Actor | null, personId: string, input: unknown) {
	const a = requireAny(actor, 'visitation.log');
	return db.transaction(async (tx) => {
		const [p] = await tx.select().from(schema.person).where(and(eq(schema.person.id, personId), isNull(schema.person.deletedAt)));
		if (!p) error(404, 'Person not found.');
		const d = followUpSchema.parse(input);
		const assignee = parseAssignee(d.assignee);
		await checkAssignee(tx, assignee, a);
		const before = { followUpPersonId: p.followUpPersonId, followUpTeamId: p.followUpTeamId, followUpStep: p.followUpStep, followUpDue: p.followUpDue };
		const after = {
			followUpPersonId: assignee === undefined ? p.followUpPersonId : assignee.personId,
			followUpTeamId: assignee === undefined ? p.followUpTeamId : assignee.teamId,
			followUpStep: d.nextStep === undefined ? p.followUpStep : d.nextStep,
			followUpDue: d.nextStepDue === undefined ? p.followUpDue : d.nextStepDue
		};
		await tx.update(schema.person).set(after).where(eq(schema.person.id, personId));
		await audit(tx, a, { action: 'update', entity: 'follow_up', entityId: personId, before, after });
		if (after.followUpPersonId !== before.followUpPersonId) await noteAssignments(tx, after.followUpPersonId, [personId], after.followUpStep, a.personId);
		return after;
	});
}

/** Visitation workers (people) and teams: for "who went" and "assigned to" pickers. */
export async function visitationWorkers(actor: Actor | null) {
	const { listWorkers, listTeams } = await import('./workers');
	return { workers: await listWorkers(actor), teams: await listTeams(actor) };
}

// ---------------------------------------------------------------------------
// The Visitors page and follow-up lists
// ---------------------------------------------------------------------------

/** no_letter: a first visit on file and no letter yet (Letters), so the office can batch Monday's letters. */
export const VISITOR_FILTERS = ['mine', 'not_contacted', 'overdue', 'saved', 'stale', 'no_letter'] as const;
export type VisitorFilter = (typeof VISITOR_FILTERS)[number];

export const visitorsQuerySchema = z.object({
	status: z.enum(['nonmembers', 'new', 'visitors', 'attenders', 'prospects']).default('nonmembers'),
	q: z.string().trim().max(100).optional(),
	filter: z.enum(VISITOR_FILTERS).optional(),
	source: z.enum(SOURCES).optional(),
	/** For filter=stale: days without contact (the church setting by default). */
	days: z.coerce.number().int().min(1).max(365).optional(),
	tags: z.string().max(400).optional(),
	tagMode: z.enum(['all', 'any']).optional()
});

const STATUS_SETS: Record<string, string[]> = {
	nonmembers: ['attender', 'visitor', 'prospect'],
	/** "Not contacted" lists (the dashboard card, the follow-up page): newcomers, never regular attenders. */
	new: ['visitor', 'prospect'],
	visitors: ['visitor'],
	attenders: ['attender'],
	prospects: ['prospect']
};

/** "Mine": follow-ups assigned to the user's linked person, or to a visitation team they are on. */
export async function mineSql(a: Actor) {
	const pid = await myPersonId(a);
	const teams = await myTeamIds(a);
	const parts = [];
	if (pid) parts.push(sql`p.follow_up_person_id = ${pid}`);
	if (teams.length) parts.push(sql`p.follow_up_team_id in (${sql.join(teams.map((t) => sql`${t}::uuid`), sql`, `)})`);
	return parts.length ? sql`(${sql.join(parts, sql` or `)})` : sql`false`;
}

/** Days without contact before a visitor shows as needing a call (church setting, default 7). */
export async function staleDays() {
	const [row] = await db.select().from(schema.setting).where(eq(schema.setting.key, 'visitation'));
	const v = (row?.value as { staleDays?: number } | undefined)?.staleDays;
	return Number.isInteger(v) && v! > 0 ? v! : 7;
}

export interface VisitorRow {
	tags: { id: string; name: string }[];
	id: string;
	firstName: string;
	lastName: string;
	preferredName: string | null;
	householdId: string | null;
	householdName: string | null;
	status: string;
	firstVisitDate: string | null;
	phone: string | null;
	photoKey: string | null;
	timesVisited: number;
	lastContactDate: string | null;
	lastContactOutcomes: string[];
	/** "person:<id>" or "team:<id>", or null. */
	assignee: string | null;
	assignedToName: string | null;
	nextStep: string | null;
	nextStepDue: string | null;
	needsFollowUp: boolean;
	overdue: boolean;
	savedNotBaptized: boolean;
}

/**
 * Visitors, prospects and attenders with their follow-up state. Needs follow-up first (never contacted,
 * or the next step is overdue), then by first visit, newest first.
 */
export async function listVisitors(actor: Actor | null, input: unknown = {}): Promise<VisitorRow[]> {
	const a = requireAny(actor, 'people.view', 'people.class');
	const f = visitorsQuerySchema.parse(input);
	// Account placeholders are stand-ins for user accounts, never people to follow up.
	const where = [sql`p.deleted_at is null`, sql`not p.account_placeholder`, sql`${statusSql()} in (${sql.join(STATUS_SETS[f.status].map((s) => sql`${s}`), sql`, `)})`];
	if (!a.perms.has('people.view')) {
		const ids = await classPersonIds(a);
		if (!ids.length) return [];
		where.push(sql`p.id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})`);
	}
	const search = splitTagSearch(f.q);
	const tagNames = [...parseTagParam(f.tags), ...search.tags];
	if (tagNames.length && a.perms.has('people.view')) {
		const t = tagFilterSql('person', 'p', tagNames, f.tagMode ?? 'all');
		if (t) where.push(t);
	}
	if (search.text) {
		const like = '%' + search.text + '%';
		where.push(sql`((p.first_name || ' ' || p.last_name) ilike ${like} or p.last_name ilike ${like} or p.preferred_name ilike ${like} or h.name ilike ${like})`);
	}
	const visitsOf = sql`(v.person_id = p.id or (v.person_id is null and v.household_id = p.household_id))`;
	if (f.filter === 'mine') where.push(await mineSql(a));
	// Not contacted: visitors and prospects only. An attender is already coming; they are not "not contacted".
	if (f.filter === 'not_contacted') where.push(sql`${statusSql()} in ('visitor', 'prospect') and not exists (select 1 from visit v where v.deleted_at is null and ${visitsOf})`);
	if (f.filter === 'overdue') where.push(sql`p.follow_up_due < current_date`);
	if (f.filter === 'no_letter') {
		where.push(sql`p.first_visit_date is not null`);
		where.push(sql`not exists (select 1 from letter_log l where l.person_id = p.id or (l.household_id is not null and l.household_id = p.household_id and p.id = any(l.person_ids)))`);
	}
	if (f.filter === 'saved') {
		where.push(sql`exists (select 1 from spiritual_record s where s.person_id = p.id and s.deleted_at is null and s.type = 'salvation') and ${baptismStatusSql()} = 'none'`);
	}
	if (f.filter === 'stale') {
		const days = f.days ?? (await staleDays());
		// Visitors and prospects; an attender only when there is something to follow up (a next step) or
		// they were contacted before.
		where.push(sql`(${statusSql()} in ('visitor', 'prospect') or (${statusSql()} = 'attender' and (p.follow_up_step is not null or exists (select 1 from visit v where v.deleted_at is null and ${visitsOf}))))`);
		where.push(sql`coalesce((select max(v.visit_date) from visit v where v.deleted_at is null and ${visitsOf}), p.first_visit_date, p.created_at::date) <= current_date - ${days}::int`);
	}
	if (f.source) where.push(sql`exists (select 1 from visit v where v.deleted_at is null and ${visitsOf} and v.source = ${f.source})`);

	const rows = await db.execute<Record<string, unknown>>(sql`
		select p.id, p.first_name, p.last_name, p.preferred_name, p.household_id, h.name as household_name, p.first_visit_date,
			coalesce(p.mobile_phone, h.home_phone) as phone, p.photo_key, p.follow_up_person_id, p.follow_up_team_id,
			coalesce(coalesce(ap.preferred_name, ap.first_name) || ' ' || ap.last_name, ag.name) as assigned_name, p.follow_up_step, p.follow_up_due,
			${statusSql()} as status,
			(select count(*)::int from visit v where v.deleted_at is null and v.source <> 'letter' and ${visitsOf}) as times,
			lv.visit_date as last_date, lv.outcomes as last_outcomes,
			(exists (select 1 from spiritual_record s where s.person_id = p.id and s.deleted_at is null and s.type = 'salvation') and ${baptismStatusSql()} = 'none') as saved_not_baptized
		from person p
		left join household h on h.id = p.household_id
		left join person ap on ap.id = p.follow_up_person_id
		left join "group" ag on ag.id = p.follow_up_team_id
		left join lateral (select v.visit_date, v.outcomes from visit v where v.deleted_at is null and ${visitsOf} order by v.visit_date desc, v.created_at desc limit 1) lv on true
		where ${sql.join(where, sql` and `)}
		order by (lv.visit_date is null or coalesce(p.follow_up_due < current_date, false)) desc, p.first_visit_date desc nulls last, p.created_at desc
		limit 2000`);
	const todayIso = today();
	const tags = a.perms.has('people.view') ? await tagsFor('person', rows.rows.map((r) => r.id as string)) : new Map<string, { id: string; name: string }[]>();
	return rows.rows.map((r) => {
		const lastDate = (r.last_date as string | null) ?? null;
		const due = (r.follow_up_due as string | null) ?? null;
		const overdue = Boolean(due && due < todayIso);
		return {
			tags: tags.get(r.id as string) ?? [],
			id: r.id as string,
			firstName: r.first_name as string,
			lastName: r.last_name as string,
			preferredName: r.preferred_name as string | null,
			householdId: r.household_id as string | null,
			householdName: r.household_name as string | null,
			status: r.status as string,
			firstVisitDate: r.first_visit_date as string | null,
			phone: r.phone as string | null,
			photoKey: r.photo_key as string | null,
			timesVisited: r.times as number,
			lastContactDate: lastDate,
			lastContactOutcomes: (r.last_outcomes as string[] | null) ?? [],
			assignee: r.follow_up_person_id ? `person:${r.follow_up_person_id}` : r.follow_up_team_id ? `team:${r.follow_up_team_id}` : null,
			assignedToName: r.assigned_name as string | null,
			nextStep: r.follow_up_step as string | null,
			nextStepDue: due,
			needsFollowUp: !lastDate || overdue,
			overdue,
			savedNotBaptized: Boolean(r.saved_not_baptized)
		};
	});
}

export async function getVisitationSettings(actor: Actor | null) {
	requireAny(actor, 'people.view', 'admin.settings');
	return { staleDays: await staleDays() };
}

export async function updateVisitationSettings(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'admin.settings');
	const after = z.object({ staleDays: z.number().int().min(1, 'Use at least 1 day.').max(90, 'Use at most 90 days.') }).parse(input);
	const before = { staleDays: await staleDays() };
	await db.transaction(async (tx) => {
		await tx.insert(schema.setting).values({ key: 'visitation', value: after }).onConflictDoUpdate({ target: schema.setting.key, set: { value: after, updatedAt: sql`now()` } });
		await audit(tx, a, { action: 'update', entity: 'setting', entityId: 'visitation', before, after });
	});
	return after;
}

/** Dashboard follow-up cards. Each count is the length of the Visitors list it links to. */
export async function followUpSummary(actor: Actor | null) {
	const a = requireAny(actor, 'people.view');
	const days = await staleDays();
	// "Visitors not contacted": visitors and prospects only (the card links to the same list).
	const stale = await listVisitors(a, { filter: 'stale', status: 'new', days });
	const saved = await listVisitors(a, { filter: 'saved' });
	const mine = a.perms.has('visitation.log') ? await listVisitors(a, { filter: 'mine' }) : null;
	const five = (rows: VisitorRow[]) => rows.slice(0, 5).map((p) => ({ id: p.id, name: `${p.preferredName ?? p.firstName} ${p.lastName}` }));
	return {
		staleDays: days,
		stale: stale.length,
		stalePeople: five(stale),
		saved: { count: saved.length, people: five(saved) },
		mine: mine ? { count: mine.length, overdue: mine.filter((p) => p.overdue).length, people: five(mine) } : null
	};
}

// ---------------------------------------------------------------------------
// Visitation night sheet
// ---------------------------------------------------------------------------

export const sheetQuerySchema = z.object({
	/** The assignees to include: comma-separated "person:<id>" and "team:<id>". Empty means every assignee. */
	team: z.preprocess((v) => (typeof v === 'string' ? v.split(',').map((s) => s.trim()).filter(Boolean) : v), z.array(z.string()).max(50).default([])),
	/** An area: ZIP code, or its first digits. */
	zip: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().regex(/^[0-9]{1,5}$/, 'Enter a ZIP code (digits only).').optional())
});

export interface SheetEntry {
	key: string;
	personIds: { id: string; name: string }[];
	names: string;
	address: string[];
	postalCode: string | null;
	phone: string | null;
	firstVisitDate: string | null;
	lastContactDate: string | null;
	lastContactOutcomes: string[];
	nextStep: string | null;
	nextStepDue: string | null;
}

/**
 * Everyone with an assigned follow-up, grouped by assignee. People of one household with the same
 * assignee share an entry (a household visit assigns the head and spouse together).
 */
export async function visitationSheet(actor: Actor | null, input: unknown = {}) {
	requireAny(actor, 'visitation.log');
	const f = sheetQuerySchema.parse(input);
	const where = [sql`p.deleted_at is null`, sql`(p.follow_up_person_id is not null or p.follow_up_team_id is not null)`, sql`p.deceased_date is null`];
	if (f.team.length) {
		const keys = f.team.map((t) => (t.includes(':') ? t : `person:${t}`));
		where.push(sql`(case when p.follow_up_team_id is not null then 'team:' || p.follow_up_team_id else 'person:' || p.follow_up_person_id end) in (${sql.join(keys.map((k) => sql`${k}`), sql`, `)})`);
	}
	if (f.zip) where.push(sql`coalesce(case when p.address1 is not null then p.postal_code end, h.postal_code, p.postal_code) like ${f.zip + '%'}`);
	const visitsOf = sql`(v.person_id = p.id or (v.person_id is null and v.household_id = p.household_id))`;
	const rows = await db.execute<Record<string, unknown>>(sql`
		select p.id, p.first_name, p.last_name, p.preferred_name, p.household_id, p.household_role, p.first_visit_date,
			case when p.follow_up_team_id is not null then 'team:' || p.follow_up_team_id else 'person:' || p.follow_up_person_id end as assignee_key,
			coalesce(ag.name, coalesce(ap.preferred_name, ap.first_name) || ' ' || ap.last_name) as assignee, p.follow_up_step, p.follow_up_due,
			coalesce(p.address1, h.address1) as address1,
			case when p.address1 is not null then p.address2 else h.address2 end as address2,
			case when p.address1 is not null then p.city else h.city end as city,
			case when p.address1 is not null then p.state else h.state end as state,
			case when p.address1 is not null then p.postal_code else h.postal_code end as postal_code,
			coalesce(p.mobile_phone, h.home_phone) as phone,
			lv.visit_date as last_date, lv.outcomes as last_outcomes
		from person p
		left join person ap on ap.id = p.follow_up_person_id
		left join "group" ag on ag.id = p.follow_up_team_id
		left join household h on h.id = p.household_id
		left join lateral (select v.visit_date, v.outcomes from visit v where v.deleted_at is null and ${visitsOf} order by v.visit_date desc, v.created_at desc limit 1) lv on true
		where ${sql.join(where, sql` and `)}
		order by assignee, p.follow_up_due nulls last, p.last_name, p.household_id, case p.household_role when 'head' then 0 when 'spouse' then 1 else 2 end, p.first_name`);

	const groups = new Map<string, { assigneeId: string; assignee: string; entries: SheetEntry[] }>();
	const byKey = new Map<string, SheetEntry>();
	for (const r of rows.rows) {
		const uid = r.assignee_key as string;
		if (!groups.has(uid)) groups.set(uid, { assigneeId: uid, assignee: r.assignee as string, entries: [] });
		const name = `${(r.preferred_name as string | null) ?? (r.first_name as string)} ${r.last_name as string}`;
		const key = `${uid}:${(r.household_id as string | null) ?? r.id}`;
		const existing = byKey.get(key);
		if (existing) {
			existing.personIds.push({ id: r.id as string, name });
			if (!existing.phone && r.phone) existing.phone = r.phone as string;
			continue;
		}
		const cityLine = [r.city, [r.state, r.postal_code].filter(Boolean).join(' ')].filter(Boolean).join(', ');
		const entry: SheetEntry = {
			key,
			personIds: [{ id: r.id as string, name }],
			names: '',
			address: [r.address1 as string | null, r.address2 as string | null, cityLine || null].filter((x): x is string => Boolean(x)),
			postalCode: (r.postal_code as string | null) ?? null,
			phone: (r.phone as string | null) ?? null,
			firstVisitDate: (r.first_visit_date as string | null) ?? null,
			lastContactDate: (r.last_date as string | null) ?? null,
			lastContactOutcomes: (r.last_outcomes as string[] | null) ?? [],
			nextStep: (r.follow_up_step as string | null) ?? null,
			nextStepDue: (r.follow_up_due as string | null) ?? null
		};
		byKey.set(key, entry);
		groups.get(uid)!.entries.push(entry);
	}
	for (const e of byKey.values()) {
		const lasts = [...new Set(e.personIds.map((p) => p.name.split(' ').slice(1).join(' ')))];
		e.names = lasts.length === 1 && e.personIds.length > 1 ? `${e.personIds.map((p) => p.name.split(' ')[0]).join(' and ')} ${lasts[0]}` : e.personIds.map((p) => p.name).join(', ');
	}
	return { filters: f, groups: [...groups.values()] };
}

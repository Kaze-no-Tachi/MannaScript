import { error } from '@sveltejs/kit';
import { and, desc, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema, type Q } from '../db';
import { audit } from '../audit';
import { can, classPersonIds, peopleScope, requireAny, requirePersonVisible, type Actor } from '../actor';
import { validateCustom } from './customFields';
import { splitTagSearch, parseTagParam } from '#lib/tags';
import { tagFilterSql, tagsFor } from './tags';
import { STATUS_GROUPS, baptismStatusSql, defined, isoDate, optDate, optText, reqText, statusSql, today, type PersonStatus } from './common';
import { parseQuery, personMatchSql, personRankSql } from './search';
import { revokePassesIfGone } from '../pass/revoke';

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

const email = z.preprocess((v) => (v === '' ? null : v), z.string().trim().email('Not an email address').max(200).nullable().optional());

const personFields = {
	firstName: reqText(80),
	lastName: reqText(80),
	middleName: optText(80),
	suffix: optText(20),
	preferredName: optText(80),
	birthDate: optDate,
	gender: z.preprocess((v) => (v === '' ? null : v), z.enum(['male', 'female']).nullable().optional()),
	mobilePhone: optText(40),
	email,
	address1: optText(200),
	address2: optText(200),
	city: optText(100),
	state: optText(40),
	postalCode: optText(20),
	householdRole: z.enum(['head', 'spouse', 'child', 'other']).optional(),
	nonMemberStatus: z.enum(['attender', 'visitor', 'prospect']).optional(),
	nonResident: z.boolean().optional(),
	deceasedDate: optDate,
	weddingDate: optDate,
	firstVisitDate: optDate,
	/** Visitation worker, and optional phone and email for visitation messages (blank: their own). */
	visitationWorker: z.boolean().optional(),
	workerPhone: optText(40),
	workerEmail: email,
	custom: z.record(z.string(), z.unknown()).optional()
};

export const personCreateSchema = z.object({ ...personFields, householdId: z.string().uuid().nullable().optional() });
export const personUpdateSchema = z.object(personFields).partial();
/** Relationship to the head of the household someone moves into, and the household role it gives. */
export const RELATION_TO_HEAD = { spouse: 'spouse', child: 'child', parent: 'other', other: 'other' } as const;

export const moveSchema = z
	.object({
		/** An existing household, or newHousehold to start one. */
		householdId: z.string().uuid().optional(),
		newHousehold: z.object({ name: reqText(120) }).optional(),
		householdRole: z.enum(['head', 'spouse', 'child', 'other']).optional(),
		/** Moving into a household from its page: spouse, child or parent also records the family link to the head. */
		relationshipToHead: z.enum(['spouse', 'child', 'parent', 'other']).optional(),
		/** When the move leaves their old household with no one in it: keep it (the default), or archive it. The dialogs always ask. */
		emptyHousehold: z.enum(['keep', 'archive']).optional(),
		date: isoDate.optional()
	})
	.refine((d) => Boolean(d.householdId) !== Boolean(d.newHousehold), { message: 'Choose a household, or start a new one.' });

export const listFiltersSchema = z.object({
	q: z.string().trim().max(100).optional(),
	status: z.enum(Object.keys(STATUS_GROUPS) as [keyof typeof STATUS_GROUPS, ...(keyof typeof STATUS_GROUPS)[]]).optional(),
	gender: z.enum(['male', 'female']).optional(),
	birthdayMonth: z.coerce.number().int().min(1).max(12).optional(),
	ageMin: z.coerce.number().int().min(0).max(130).optional(),
	ageMax: z.coerce.number().int().min(0).max(130).optional(),
	receivedFrom: isoDate.optional(),
	receivedTo: isoDate.optional(),
	householdRole: z.enum(['head', 'spouse', 'child', 'other']).optional(),
	customKey: z.string().max(60).optional(),
	customValue: z.string().max(200).optional(),
	/** Tag names, comma separated, and whether a row needs all of them or any one. */
	tags: z.string().max(400).optional(),
	tagMode: z.enum(['all', 'any']).optional(),
	/** name (default) or first_visit (newest first, for the Visitors page) */
	sort: z.enum(['name', 'first_visit']).optional(),
	limit: z.coerce.number().int().min(1).max(2000).optional()
});
export type ListFilters = z.infer<typeof listFiltersSchema>;

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export interface PersonRow {
	id: string;
	tags: { id: string; name: string }[];
	firstName: string;
	lastName: string;
	preferredName: string | null;
	householdId: string | null;
	householdName: string | null;
	status: PersonStatus;
	receivedDate: string | null;
	receivedType: string | null;
	dismissedDate: string | null;
	dismissedType: string | null;
	firstVisitDate: string | null;
	mobilePhone: string | null;
	homePhone: string | null;
	email: string | null;
	birthDate: string | null;
	photoKey: string | null;
	/** Only for actors with spiritual.view: yes | yes_elsewhere | needs | unknown */
	baptized?: string;
	savedDate?: string | null;
}

/**
 * The list filter bar's conditions on a person (alias `p`): search text and #tags, status, gender,
 * household role, birthday month, age, received dates and a custom field. The people list and custom
 * reports (src/lib/server/reports/custom.ts) both use it, so a saved list and a report filter the same way.
 * Tags apply only for people.view (not class-only scopes).
 */
export function personFilterSql(a: Actor, f: Omit<ListFilters, 'sort' | 'limit'>): SQL[] {
	const where: SQL[] = [];
	// "#piano smith": the tag piano, and the text smith.
	const search = splitTagSearch(f.q);
	const tagNames = [...parseTagParam(f.tags), ...search.tags];
	if (tagNames.length && can(a, 'people.view')) {
		const t = tagFilterSql('person', 'p', tagNames, f.tagMode ?? 'all');
		if (t) where.push(t);
	}
	const text = search.text || undefined;
	// The same matching as global search: case and accents ignored, "last, first", phones by digits.
	if (text) where.push(personMatchSql(parseQuery(text), { household: true }));
	const group = f.status ? STATUS_GROUPS[f.status] : null;
	if (group) where.push(sql`${statusSql()} in (${sql.join(group.map((s) => sql`${s}`), sql`, `)})`);
	if (f.gender) where.push(sql`p.gender = ${f.gender}`);
	if (f.householdRole) where.push(sql`p.household_role = ${f.householdRole}`);
	if (f.birthdayMonth) where.push(sql`extract(month from p.birth_date) = ${f.birthdayMonth}`);
	if (f.ageMin !== undefined) where.push(sql`p.birth_date <= current_date - make_interval(years => ${f.ageMin})`);
	if (f.ageMax !== undefined) where.push(sql`p.birth_date > current_date - make_interval(years => ${f.ageMax + 1})`);
	if (f.receivedFrom || f.receivedTo) {
		where.push(sql`exists (select 1 from membership_event e where e.person_id = p.id and e.deleted_at is null and e.type like 'received_%'
			${f.receivedFrom ? sql`and e.event_date >= ${f.receivedFrom}` : sql``} ${f.receivedTo ? sql`and e.event_date <= ${f.receivedTo}` : sql``})`);
	}
	if (f.customKey && f.customValue !== undefined) where.push(sql`p.custom ->> ${f.customKey} = ${f.customValue}`);
	return where;
}

/** The people list. Teachers see their class only; counters see names and envelope numbers only. */
export async function listPeople(actor: Actor | null, input: unknown = {}) {
	const a = requireAny(actor, 'people.view', 'people.class', 'people.names');
	const f = listFiltersSchema.parse(input);
	const scope = peopleScope(a);
	if (scope === 'names') return listNamesAndEnvelopes(a, f.q);

	const where: SQL[] = [sql`p.deleted_at is null`, sql`not p.account_placeholder`];
	if (scope === 'class') {
		const ids = await classPersonIds(a);
		if (!ids.length) return [];
		where.push(sql`p.id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})`);
	}
	where.push(...personFilterSql(a, f));

	const spiritual = can(a, 'spiritual.view');
	const rows = await db.execute<Record<string, unknown>>(sql`
		select p.id, p.first_name, p.last_name, p.preferred_name, p.household_id, h.name as household_name,
			p.first_visit_date, p.mobile_phone, h.home_phone, p.email, p.birth_date, p.photo_key,
			${statusSql()} as status,
			r.event_date as received_date, r.type as received_type,
			d.event_date as dismissed_date, d.type as dismissed_type
			${spiritual ? sql`, ${baptismStatusSql()} as baptized,
				(select s.event_date from spiritual_record s where s.person_id = p.id and s.deleted_at is null and s.type = 'salvation' order by s.event_date desc nulls last limit 1) as saved_date` : sql``}
		from person p
		left join household h on h.id = p.household_id
		left join lateral (select e.event_date, e.type from membership_event e where e.person_id = p.id and e.deleted_at is null and e.type like 'received_%' order by e.event_date desc, e.created_at desc limit 1) r on true
		left join lateral (select e.event_date, e.type from membership_event e where e.person_id = p.id and e.deleted_at is null and e.type like 'dismissed_%' order by e.event_date desc, e.created_at desc limit 1) d on true
		where ${sql.join(where, sql` and `)}
		order by ${f.sort === 'first_visit' ? sql`p.first_visit_date desc nulls last, p.created_at desc,` : sql``} p.last_name, coalesce(p.preferred_name, p.first_name)
		limit ${f.limit ?? 2000}`);
	const tags = can(a, 'people.view') ? await tagsFor('person', rows.rows.map((r) => r.id as string)) : new Map();
	return rows.rows.map(
		(r): PersonRow => ({
			tags: tags.get(r.id as string) ?? [],
			id: r.id as string,
			firstName: r.first_name as string,
			lastName: r.last_name as string,
			preferredName: r.preferred_name as string | null,
			householdId: r.household_id as string | null,
			householdName: r.household_name as string | null,
			status: r.status as PersonStatus,
			receivedDate: r.received_date as string | null,
			receivedType: r.received_type as string | null,
			dismissedDate: r.dismissed_date as string | null,
			dismissedType: r.dismissed_type as string | null,
			firstVisitDate: r.first_visit_date as string | null,
			mobilePhone: r.mobile_phone as string | null,
			homePhone: r.home_phone as string | null,
			email: r.email as string | null,
			birthDate: r.birth_date as string | null,
			photoKey: r.photo_key as string | null,
			...(spiritual ? { baptized: r.baptized as string, savedDate: r.saved_date as string | null } : {})
		})
	);
}

/** Counters: names and current envelope numbers only, nothing else. */
async function listNamesAndEnvelopes(actor: Actor, q?: string) {
	requireAny(actor, 'people.names');
	const like = q ? '%' + q + '%' : null;
	const rows = await db.execute<{ id: string; first_name: string; last_name: string; preferred_name: string | null; envelope_number: string | null }>(sql`
		select p.id, p.first_name, p.last_name, p.preferred_name,
			coalesce(
				(select ea.envelope_number from giving_unit gu join envelope_assignment ea on ea.giving_unit_id = gu.id and ea.end_date is null
					where gu.deleted_at is null and gu.kind = 'individual' and gu.person_id = p.id limit 1),
				(select ea.envelope_number from giving_unit gu join envelope_assignment ea on ea.giving_unit_id = gu.id and ea.end_date is null
					where gu.deleted_at is null and gu.kind = 'household' and gu.household_id = p.household_id limit 1)
			) as envelope_number
		from person p
		where p.deleted_at is null and p.deceased_date is null and not p.account_placeholder
		${like ? sql`and ((p.first_name || ' ' || p.last_name) ilike ${like} or p.last_name ilike ${like} or p.preferred_name ilike ${like})` : sql``}
		order by p.last_name, p.first_name`);
	return rows.rows.map((r) => ({
		id: r.id,
		firstName: r.first_name,
		lastName: r.last_name,
		preferredName: r.preferred_name,
		envelopeNumber: r.envelope_number
	}));
}

const INVERSE: Record<string, string> = { parent: 'child', guardian: 'ward', grandparent: 'grandchild', spouse: 'spouse', sibling: 'sibling' };
const LABELS: Record<string, [string, string, string]> = {
	spouse: ['Husband', 'Wife', 'Spouse'],
	parent: ['Father', 'Mother', 'Parent'],
	child: ['Son', 'Daughter', 'Child'],
	sibling: ['Brother', 'Sister', 'Sibling'],
	guardian: ['Guardian', 'Guardian', 'Guardian'],
	ward: ['Ward', 'Ward', 'Ward'],
	grandparent: ['Grandfather', 'Grandmother', 'Grandparent'],
	grandchild: ['Grandson', 'Granddaughter', 'Grandchild']
};
export function relationLabel(role: string, gender: string | null) {
	const l = LABELS[role] ?? ['Relative', 'Relative', 'Relative'];
	return gender === 'male' ? l[0] : gender === 'female' ? l[1] : l[2];
}

/** Husband, wife, son or daughter from household roles, when no family link says otherwise. */
function impliedRelation(viewerRole: string, otherRole: string, otherGender: string | null) {
	const parent = viewerRole === 'head' || viewerRole === 'spouse';
	if (parent && (otherRole === 'head' || otherRole === 'spouse') && viewerRole !== otherRole) return relationLabel('spouse', otherGender);
	if (parent && otherRole === 'child') return relationLabel('child', otherGender);
	if (viewerRole === 'child' && (otherRole === 'head' || otherRole === 'spouse')) return relationLabel('parent', otherGender);
	if (viewerRole === 'child' && otherRole === 'child') return relationLabel('sibling', otherGender);
	return null;
}

async function personStatus(q: Q, id: string): Promise<PersonStatus> {
	const r = await q.execute<{ status: PersonStatus }>(sql`select ${statusSql()} as status from person p where p.id = ${id}`);
	return r.rows[0]?.status ?? 'attender';
}

/** Full profile. Spiritual records only with spiritual.view; a giving unit link only with giving.view. */
export async function getPerson(actor: Actor | null, id: string) {
	const a = await requirePersonVisible(actor, id);
	const [p] = await db.select().from(schema.person).where(and(eq(schema.person.id, id), isNull(schema.person.deletedAt)));
	if (!p) error(404, 'Person not found.');
	const household = p.householdId
		? (await db.select().from(schema.household).where(eq(schema.household.id, p.householdId)))[0] ?? null
		: null;
	const status = await personStatus(db, id);
	const events = await db
		.select()
		.from(schema.membershipEvent)
		.where(and(eq(schema.membershipEvent.personId, id), isNull(schema.membershipEvent.deletedAt)))
		.orderBy(desc(schema.membershipEvent.eventDate), desc(schema.membershipEvent.createdAt));

	const householdMembers = p.householdId
		? (
				await db.execute<{ id: string; first_name: string; last_name: string; preferred_name: string | null; gender: string | null; household_role: string; photo_key: string | null; status: string }>(sql`
				select p.id, p.first_name, p.last_name, p.preferred_name, p.gender, p.household_role, p.photo_key, ${statusSql()} as status
				from person p where p.household_id = ${p.householdId} and p.id <> ${id} and p.deleted_at is null
				order by case p.household_role when 'head' then 0 when 'spouse' then 1 when 'child' then 3 else 2 end, p.birth_date nulls last`)
			).rows
		: [];

	const rels = await db.execute<{ id: string; kind: string; mine: boolean; other_id: string; first_name: string; last_name: string; preferred_name: string | null; gender: string | null; household_id: string | null; household_name: string | null; photo_key: string | null }>(sql`
		select r.id, r.kind, (r.person_id = ${id}) as mine, o.id as other_id, o.first_name, o.last_name, o.preferred_name, o.gender, o.household_id, h.name as household_name, o.photo_key
		from relationship r
		join person o on o.id = case when r.person_id = ${id} then r.related_person_id else r.person_id end
		left join household h on h.id = o.household_id
		where (r.person_id = ${id} or r.related_person_id = ${id}) and o.deleted_at is null`);
	const relationships = rels.rows.map((r) => {
		// Row "A is <kind> of B". Seen from A, B is the inverse; seen from B, A is <kind>.
		const role = r.mine ? INVERSE[r.kind] : r.kind;
		return {
			id: r.id,
			personId: r.other_id,
			name: `${r.preferred_name ?? r.first_name} ${r.last_name}`,
			role,
			label: relationLabel(role, r.gender),
			householdId: r.household_id,
			householdName: r.household_name,
			photoKey: r.photo_key,
			sameHousehold: r.household_id !== null && r.household_id === p.householdId
		};
	});

	const history = await db
		.select({ householdId: schema.householdHistory.householdId, name: schema.household.name, role: schema.householdHistory.role, startDate: schema.householdHistory.startDate, endDate: schema.householdHistory.endDate })
		.from(schema.householdHistory)
		.innerJoin(schema.household, eq(schema.household.id, schema.householdHistory.householdId))
		.where(eq(schema.householdHistory.personId, id))
		.orderBy(desc(schema.householdHistory.startDate));

	const spiritual = can(a, 'spiritual.view')
		? await db
				.select()
				.from(schema.spiritualRecord)
				.where(and(eq(schema.spiritualRecord.personId, id), isNull(schema.spiritualRecord.deletedAt)))
				.orderBy(desc(schema.spiritualRecord.eventDate))
		: null;

	let givingUnit: { id: string; envelopeNumber: string | null } | null = null;
	if (can(a, 'giving.view')) {
		const r = await db.execute<{ id: string; envelope_number: string | null }>(sql`
			select gu.id, (select ea.envelope_number from envelope_assignment ea where ea.giving_unit_id = gu.id and ea.end_date is null limit 1) as envelope_number
			from giving_unit gu where gu.deleted_at is null and ((gu.kind = 'individual' and gu.person_id = ${id}) or (gu.kind = 'household' and gu.household_id = ${p.householdId}))
			order by (gu.kind = 'individual') desc limit 1`);
		if (r.rows[0]) givingUnit = { id: r.rows[0].id, envelopeNumber: r.rows[0].envelope_number };
	}

	const [last] = await db
		.select({ at: schema.auditLog.at, userName: schema.auditLog.userName })
		.from(schema.auditLog)
		.where(and(eq(schema.auditLog.entity, 'person'), eq(schema.auditLog.entityId, id)))
		.orderBy(desc(schema.auditLog.id))
		.limit(1);

	return {
		person: p,
		status,
		household,
		householdMembers: householdMembers.map((m) => ({
			id: m.id,
			name: `${m.preferred_name ?? m.first_name} ${m.last_name}`,
			firstName: m.first_name,
			lastName: m.last_name,
			householdRole: m.household_role,
			status: m.status,
			photoKey: m.photo_key,
			relation: relationships.find((r) => r.personId === m.id)?.label ?? impliedRelation(p.householdRole, m.household_role, m.gender)
		})),
		relationships,
		history,
		events,
		spiritual,
		givingUnit,
		lastChanged: last ?? null
	};
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

async function loadPerson(q: Q, id: string) {
	const [p] = await q.select().from(schema.person).where(and(eq(schema.person.id, id), isNull(schema.person.deletedAt)));
	if (!p) error(404, 'Person not found.');
	return p;
}

async function requireHousehold(q: Q, id: string) {
	const [h] = await q.select({ id: schema.household.id }).from(schema.household).where(and(eq(schema.household.id, id), isNull(schema.household.deletedAt)));
	if (!h) error(400, 'That household does not exist.');
}

export async function createPerson(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'people.edit');
	const data = personCreateSchema.parse(input);
	return db.transaction(async (tx) => {
		if (data.householdId) await requireHousehold(tx, data.householdId);
		const custom = data.custom ? await validateCustom(tx, data.custom) : {};
		const [row] = await tx
			.insert(schema.person)
			.values({ ...(defined(data) as typeof data), firstName: data.firstName, lastName: data.lastName, custom, householdRole: data.householdRole ?? 'other' })
			.returning();
		if (row.householdId) {
			await tx.insert(schema.householdHistory).values({ personId: row.id, householdId: row.householdId, role: row.householdRole, startDate: today() });
		}
		await audit(tx, a, { action: 'create', entity: 'person', entityId: row.id, after: row });
		return row;
	});
}

export async function updatePerson(actor: Actor | null, id: string, input: unknown) {
	const a = requireAny(actor, 'people.edit');
	const data = personUpdateSchema.parse(input);
	return db.transaction(async (tx) => {
		const before = await loadPerson(tx, id);
		const patch: Record<string, unknown> = defined(data);
		if (data.custom) patch.custom = { ...(before.custom as object), ...(await validateCustom(tx, data.custom)) };
		const [after] = await tx.update(schema.person).set({ ...patch, updatedAt: new Date() }).where(eq(schema.person.id, id)).returning();
		if (data.householdRole && data.householdRole !== before.householdRole && before.householdId) {
			await tx
				.update(schema.householdHistory)
				.set({ role: data.householdRole })
				.where(and(eq(schema.householdHistory.personId, id), isNull(schema.householdHistory.endDate)));
		}
		await audit(tx, a, { action: 'update', entity: 'person', entityId: id, before, after });
		// Died, or no longer a member or attender: their pass, if any, stops.
		await revokePassesIfGone(tx, a, id);
		return after;
	});
}

/** Soft delete. The record stays in the database and in audit history; it disappears from lists. */
export async function deletePerson(actor: Actor | null, id: string) {
	const a = requireAny(actor, 'people.edit');
	return db.transaction(async (tx) => {
		const before = await loadPerson(tx, id);
		const [after] = await tx.update(schema.person).set({ deletedAt: new Date() }).where(eq(schema.person.id, id)).returning();
		await audit(tx, a, { action: 'delete', entity: 'person', entityId: id, before, after });
		await revokePassesIfGone(tx, a, id);
		return { ok: true };
	});
}

/** Moves a person to another household in one step, keeping where they lived before. */
/**
 * Moves a person into another household (or a new one): ends the old household history row, starts a new
 * one, and writes one audit row. The one move used by "Move to another household" on the person page and
 * by "Add a person" › someone already in MannaScript on the household page. When the old household would
 * be left empty it is kept unless the caller asks to archive it (archived households are soft deleted,
 * history kept); the dialogs ask.
 */
export async function movePerson(actor: Actor | null, id: string, input: unknown) {
	const a = requireAny(actor, 'people.edit');
	const data = moveSchema.parse(input);
	const date = data.date ?? today();
	const role = data.householdRole ?? (data.relationshipToHead ? RELATION_TO_HEAD[data.relationshipToHead] : data.newHousehold ? 'head' : null);
	if (!role) error(400, 'Choose their role in the household.');
	return db.transaction(async (tx) => {
		const before = await loadPerson(tx, id);
		let householdId = data.householdId;
		if (data.newHousehold) {
			const [h] = await tx.insert(schema.household).values({ name: data.newHousehold.name }).returning();
			await audit(tx, a, { action: 'create', entity: 'household', entityId: h.id, after: h, meta: { forMoveOf: id } });
			householdId = h.id;
		} else await requireHousehold(tx, householdId!);
		if (before.householdId === householdId) error(400, 'They already live in that household.');

		// The household they leave: if no one else lives there, keep or archive it, as the caller chose.
		let archive: typeof schema.household.$inferSelect | null = null;
		if (before.householdId) {
			const [old] = await tx.select().from(schema.household).where(and(eq(schema.household.id, before.householdId), isNull(schema.household.deletedAt)));
			const [{ n }] = await tx
				.select({ n: sql<number>`count(*)::int` })
				.from(schema.person)
				.where(and(eq(schema.person.householdId, before.householdId), isNull(schema.person.deletedAt), sql`${schema.person.id} <> ${id}`));
			if (old && n === 0 && data.emptyHousehold === 'archive') archive = old;
		}

		await tx
			.update(schema.householdHistory)
			.set({ endDate: date })
			.where(and(eq(schema.householdHistory.personId, id), isNull(schema.householdHistory.endDate)));
		await tx.insert(schema.householdHistory).values({ personId: id, householdId: householdId!, role, startDate: date });
		const [after] = await tx
			.update(schema.person)
			.set({ householdId: householdId!, householdRole: role, updatedAt: new Date() })
			.where(eq(schema.person.id, id))
			.returning();
		await audit(tx, a, { action: 'move', entity: 'person', entityId: id, before, after, meta: { date, fromHouseholdId: before.householdId, toHouseholdId: householdId, relationshipToHead: data.relationshipToHead ?? null } });

		// Spouse, child or parent of the head: record the family link too, unless it is already there.
		const rel = data.relationshipToHead;
		if (rel && rel !== 'other') {
			const [head] = await tx
				.select({ id: schema.person.id })
				.from(schema.person)
				.where(and(eq(schema.person.householdId, householdId!), eq(schema.person.householdRole, 'head'), isNull(schema.person.deletedAt), sql`${schema.person.id} <> ${id}`));
			if (head) {
				// Stored as "personId is <kind> of relatedPersonId"; a child is stored as the head being their parent.
				const [personId, relatedPersonId, kind] = rel === 'child' ? [head.id, id, 'parent'] : [id, head.id, rel];
				const [dupe] = await tx
					.select({ id: schema.relationship.id })
					.from(schema.relationship)
					.where(
						and(
							eq(schema.relationship.kind, kind),
							or(
								and(eq(schema.relationship.personId, personId), eq(schema.relationship.relatedPersonId, relatedPersonId)),
								kind === 'spouse' ? and(eq(schema.relationship.personId, relatedPersonId), eq(schema.relationship.relatedPersonId, personId)) : sql`false`
							)
						)
					);
				if (!dupe) {
					const [row] = await tx.insert(schema.relationship).values({ personId, relatedPersonId, kind }).returning();
					await audit(tx, a, { action: 'create', entity: 'relationship', entityId: row.id, after: row });
				}
			}
		}

		if (archive) {
			const [gone] = await tx.update(schema.household).set({ deletedAt: new Date() }).where(eq(schema.household.id, archive.id)).returning();
			await audit(tx, a, { action: 'delete', entity: 'household', entityId: archive.id, before: archive, after: gone, meta: { reason: 'archived when its last person moved out', personId: id } });
		}
		return { ...after, archivedHouseholdId: archive?.id ?? null };
	});
}

export const relationshipSchema = z.object({
	personId: z.string().uuid(),
	relatedPersonId: z.string().uuid(),
	/** "personId is <kind> of relatedPersonId". child, ward and grandchild are accepted and stored as their inverse. */
	kind: z.enum(['spouse', 'parent', 'child', 'sibling', 'guardian', 'ward', 'grandparent', 'grandchild'])
});

export async function createRelationship(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'people.edit');
	let { personId, relatedPersonId, kind } = relationshipSchema.parse(input);
	if (personId === relatedPersonId) error(400, 'A person cannot be related to themselves.');
	const flip: Record<string, string> = { child: 'parent', ward: 'guardian', grandchild: 'grandparent' };
	if (flip[kind]) {
		[personId, relatedPersonId] = [relatedPersonId, personId];
		kind = flip[kind] as typeof kind;
	}
	return db.transaction(async (tx) => {
		await loadPerson(tx, personId);
		await loadPerson(tx, relatedPersonId);
		const symmetric = kind === 'spouse' || kind === 'sibling';
		const [dupe] = await tx
			.select({ id: schema.relationship.id })
			.from(schema.relationship)
			.where(
				and(
					eq(schema.relationship.kind, kind),
					symmetric
						? or(
								and(eq(schema.relationship.personId, personId), eq(schema.relationship.relatedPersonId, relatedPersonId)),
								and(eq(schema.relationship.personId, relatedPersonId), eq(schema.relationship.relatedPersonId, personId))
							)
						: and(eq(schema.relationship.personId, personId), eq(schema.relationship.relatedPersonId, relatedPersonId))
				)
			);
		if (dupe) error(409, 'That family link already exists.');
		const [row] = await tx.insert(schema.relationship).values({ personId, relatedPersonId, kind }).returning();
		await audit(tx, a, { action: 'create', entity: 'relationship', entityId: row.id, after: row });
		return row;
	});
}

export async function deleteRelationship(actor: Actor | null, id: string) {
	const a = requireAny(actor, 'people.edit');
	return db.transaction(async (tx) => {
		const [before] = await tx.select().from(schema.relationship).where(eq(schema.relationship.id, id));
		if (!before) error(404, 'Family link not found.');
		await tx.delete(schema.relationship).where(eq(schema.relationship.id, id));
		await audit(tx, a, { action: 'delete', entity: 'relationship', entityId: id, before });
		return { ok: true };
	});
}

/** Minimal person lookup for pickers (relationships, giving units). */
/** For the pickers (relationships, giving units, add to household): global search's matching and ranking. */
export async function searchPeopleBrief(actor: Actor | null, q: string) {
	requireAny(actor, 'people.view');
	const pq = parseQuery(q);
	if (!pq.text) return [];
	const rows = await db.execute<{ id: string; first_name: string; last_name: string; preferred_name: string | null; household_id: string | null }>(sql`
		select p.id, p.first_name, p.last_name, p.preferred_name, p.household_id
		from person p left join household h on h.id = p.household_id and h.deleted_at is null
		where p.deleted_at is null and not p.account_placeholder and ${personMatchSql(pq)}
		order by ${personRankSql(pq)}, p.last_name, p.first_name
		limit 20`);
	return rows.rows.map((r) => ({ id: r.id, firstName: r.first_name, lastName: r.last_name, preferredName: r.preferred_name, householdId: r.household_id }));
}

export async function personIdsExist(ids: string[]) {
	if (!ids.length) return [];
	return db.select({ id: schema.person.id }).from(schema.person).where(inArray(schema.person.id, ids));
}

import { error } from '@sveltejs/kit';
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../db';
import { audit } from '../audit';
import { can, classPersonIds, requireAny, type Actor } from '../actor';
import { baptismStatusSql, isoDate, statusSql, today } from './common';
import { listFiltersSchema } from './people';
import { DISMISSED_TYPES, RECEIVED_TYPES } from '#lib/churchbook';

// ---------------------------------------------------------------------------
// Church roll as of any date: computed from membership events, never stored.
// ---------------------------------------------------------------------------

export async function churchRoll(actor: Actor | null, asOf: string = today()) {
	requireAny(actor, 'people.view');
	isoDate.parse(asOf);
	const rows = await db.execute<{ id: string; first_name: string; last_name: string; preferred_name: string | null; non_resident: boolean; household_id: string | null; household_name: string | null; received_date: string; received_type: string }>(sql`
		select p.id, p.first_name, p.last_name, p.preferred_name, p.non_resident, p.household_id, h.name as household_name, r.event_date as received_date, r.type as received_type
		from person p
		left join household h on h.id = p.household_id
		join lateral (
			select e.type, e.event_date from membership_event e
			where e.person_id = p.id and e.deleted_at is null and e.type <> 'letter_requested' and e.event_date <= ${asOf}
			order by e.event_date desc, e.created_at desc limit 1
		) r on true
		where p.deleted_at is null and r.type like 'received_%'
		order by p.last_name, p.first_name`);
	return {
		asOf,
		count: rows.rows.length,
		people: rows.rows.map((r) => ({
			id: r.id,
			name: `${r.preferred_name ?? r.first_name} ${r.last_name}`,
			firstName: r.first_name,
			lastName: r.last_name,
			householdId: r.household_id,
			householdName: r.household_name,
			nonResident: r.non_resident,
			receivedDate: r.received_date,
			receivedType: r.received_type
		}))
	};
}

/** Annual clerk's report: received by each method, dismissed by each method, net change. */
export async function clerkReport(actor: Actor | null, year: number) {
	requireAny(actor, 'people.view');
	if (!Number.isInteger(year) || year < 1800 || year > 2200) error(400, 'Pick a year.');
	const from = `${year}-01-01`;
	const to = `${year}-12-31`;
	const events = await db.execute<{ type: string; event_date: string; church: string | null; first_name: string; last_name: string; preferred_name: string | null }>(sql`
		select e.type, e.event_date, e.church, p.first_name, p.last_name, p.preferred_name
		from membership_event e join person p on p.id = e.person_id
		where e.deleted_at is null and p.deleted_at is null and e.type <> 'letter_requested' and e.event_date between ${from} and ${to}
		order by e.event_date, p.last_name`);
	const byType = (t: string) =>
		events.rows
			.filter((e) => e.type === t)
			.map((e) => ({ name: `${e.preferred_name ?? e.first_name} ${e.last_name}`, date: e.event_date, church: e.church }));
	const received = Object.fromEntries(RECEIVED_TYPES.map((t) => [t, byType(t)]));
	const dismissed = Object.fromEntries(DISMISSED_TYPES.map((t) => [t, byType(t)]));
	const totalReceived = RECEIVED_TYPES.reduce((n, t) => n + received[t].length, 0);
	const totalDismissed = DISMISSED_TYPES.reduce((n, t) => n + dismissed[t].length, 0);
	const start = await churchRoll(actor, `${year - 1}-12-31`);
	const end = await churchRoll(actor, to);
	const baptisms = await db.execute<{ n: number }>(sql`
		select count(*)::int as n from spiritual_record s join person p on p.id = s.person_id
		where s.deleted_at is null and p.deleted_at is null and s.type = 'baptism' and not s.elsewhere and s.event_date between ${from} and ${to}`);
	return {
		year,
		received,
		dismissed,
		totalReceived,
		totalDismissed,
		netChange: totalReceived - totalDismissed,
		rollAtStart: start.count,
		rollAtEnd: end.count,
		baptismsHere: can(actor, 'spiritual.view') ? baptisms.rows[0].n : null
	};
}

/** Birthdays and anniversaries for a month, for the bulletin. Former members and the deceased are left out. */
export async function birthdaysAndAnniversaries(actor: Actor | null, month: number) {
	requireAny(actor, 'people.view');
	if (!Number.isInteger(month) || month < 1 || month > 12) error(400, 'Pick a month.');
	const live = sql`p.deleted_at is null and not p.account_placeholder and ${statusSql()} not in ('former_member', 'deceased')`;
	const birthdays = await db.execute<{ id: string; first_name: string; last_name: string; preferred_name: string | null; birth_date: string }>(sql`
		select p.id, p.first_name, p.last_name, p.preferred_name, p.birth_date from person p
		where ${live} and extract(month from p.birth_date) = ${month}
		order by extract(day from p.birth_date), p.last_name`);
	const ann = await db.execute<{ household_id: string | null; names: string; last_name: string; wedding_date: string }>(sql`
		select p.household_id, string_agg(coalesce(p.preferred_name, p.first_name), ' and ' order by p.gender desc nulls last) as names,
			min(p.last_name) as last_name, p.wedding_date
		from person p
		where ${live} and extract(month from p.wedding_date) = ${month}
		group by p.household_id, p.wedding_date, case when p.household_id is null then p.id end
		order by extract(day from p.wedding_date), min(p.last_name)`);
	return {
		month,
		birthdays: birthdays.rows.map((r) => ({ id: r.id, name: `${r.preferred_name ?? r.first_name} ${r.last_name}`, date: r.birth_date })),
		anniversaries: ann.rows.map((r) => ({ householdId: r.household_id, name: `${r.names} ${r.last_name}`, date: r.wedding_date }))
	};
}

// ---------------------------------------------------------------------------
// Directory: households with their people. Members, non-resident members and attenders.
// ---------------------------------------------------------------------------

export async function directory(actor: Actor | null, opts: { includeVisitors?: boolean } = {}) {
	const a = requireAny(actor, 'people.view', 'people.class');
	let only: string[] | null = null;
	if (!can(a, 'people.view')) {
		only = await classPersonIds(a);
		if (!only.length) return [];
	}
	const statuses = opts.includeVisitors
		? ['member', 'non_resident_member', 'attender', 'visitor', 'prospect']
		: ['member', 'non_resident_member', 'attender'];
	const rows = await db.execute<{
		id: string; first_name: string; last_name: string; preferred_name: string | null; household_role: string; mobile_phone: string | null;
		email: string | null; photo_key: string | null; household_id: string | null; h_name: string | null; address1: string | null; address2: string | null;
		city: string | null; state: string | null; postal_code: string | null; home_phone: string | null; h_photo: string | null; status: string;
	}>(sql`
		select p.id, p.first_name, p.last_name, p.preferred_name, p.household_role, p.mobile_phone, p.email, p.photo_key, p.household_id,
			h.name as h_name, coalesce(p.address1, h.address1) as address1, case when p.address1 is not null then p.address2 else h.address2 end as address2,
			coalesce(p.city, h.city) as city, coalesce(p.state, h.state) as state, coalesce(p.postal_code, h.postal_code) as postal_code,
			h.home_phone, h.photo_key as h_photo, ${statusSql()} as status
		from person p left join household h on h.id = p.household_id and h.deleted_at is null
		where p.deleted_at is null and not p.account_placeholder and ${statusSql()} in (${sql.join(statuses.map((s) => sql`${s}`), sql`, `)})
		${only ? sql`and p.id in (${sql.join(only.map((i) => sql`${i}::uuid`), sql`, `)})` : sql``}
		order by coalesce(h.name, p.last_name), case p.household_role when 'head' then 0 when 'spouse' then 1 when 'child' then 3 else 2 end, p.birth_date nulls last`);
	const groups = new Map<string, {
		id: string; name: string; address: string[]; homePhone: string | null; photoKey: string | null; tags: string[];
		people: { id: string; name: string; role: string; mobilePhone: string | null; email: string | null; photoKey: string | null }[];
	}>();
	for (const r of rows.rows) {
		const key = r.household_id ?? 'p:' + r.id;
		if (!groups.has(key)) {
			const line2 = [r.city, [r.state, r.postal_code].filter(Boolean).join(' ')].filter(Boolean).join(', ');
			groups.set(key, {
				id: key,
				name: r.h_name ?? `${r.last_name} household`,
				address: [r.address1, r.address2, line2].filter((x): x is string => Boolean(x)),
				homePhone: r.home_phone,
				photoKey: r.h_photo,
				tags: [] as string[],
				people: []
			});
		}
		groups.get(key)!.people.push({
			id: r.id,
			name: `${r.preferred_name ?? r.first_name} ${r.last_name}`,
			role: r.household_role,
			mobilePhone: r.mobile_phone,
			email: r.email,
			photoKey: r.photo_key
		});
	}
	// Tags: on screen for people.view (household and personal tags together).
	if (can(a, 'people.view')) {
		const { tagsFor } = await import('./tags');
		const hTags = await tagsFor('household', [...groups.keys()].filter((k) => !k.startsWith('p:')));
		const pTags = await tagsFor('person', rows.rows.map((r) => r.id));
		for (const [key, g] of groups) {
			const names = new Set([...(hTags.get(key) ?? []).map((t) => t.name), ...g.people.flatMap((p) => (pTags.get(p.id) ?? []).map((t) => t.name))]);
			g.tags = [...names];
		}
	}
	return [...groups.values()];
}

// ---------------------------------------------------------------------------
// Spiritual lists
// ---------------------------------------------------------------------------

/**
 * Baptism not recorded: members received by experience and baptism who have no baptism record at all.
 * Missing data for the clerk to fill in, not a question of rebaptism (there is none).
 */
export async function baptismNotRecorded(actor: Actor | null) {
	requireAny(actor, 'spiritual.view');
	const rows = await db.execute<{ id: string; first_name: string; last_name: string; preferred_name: string | null; status: string; received_date: string }>(sql`
		select p.id, p.first_name, p.last_name, p.preferred_name, ${statusSql()} as status,
			(select max(e.event_date) from membership_event e where e.person_id = p.id and e.deleted_at is null and e.type = 'received_experience_baptism') as received_date
		from person p
		where p.deleted_at is null and ${statusSql()} in ('member', 'non_resident_member')
			and exists (select 1 from membership_event e where e.person_id = p.id and e.deleted_at is null and e.type = 'received_experience_baptism')
			and ${baptismStatusSql()} = 'none'
		order by p.last_name, p.first_name`);
	return rows.rows.map((r) => ({
		id: r.id,
		name: `${r.preferred_name ?? r.first_name} ${r.last_name}`,
		status: r.status,
		receivedDate: r.received_date
	}));
}

export async function spiritualRecordsForYear(actor: Actor | null, year: number) {
	requireAny(actor, 'spiritual.view');
	const rows = await db.execute<{ id: string; person_id: string; type: string; event_date: string | null; place: string | null; by_whom: string | null; notes: string | null; elsewhere: boolean; first_name: string; last_name: string; preferred_name: string | null }>(sql`
		select s.id, s.person_id, s.type, s.event_date, s.place, s.by_whom, s.notes, s.elsewhere, p.first_name, p.last_name, p.preferred_name
		from spiritual_record s join person p on p.id = s.person_id
		where s.deleted_at is null and p.deleted_at is null and extract(year from s.event_date) = ${year}
		order by s.event_date desc`);
	return rows.rows.map((r) => ({
		id: r.id, personId: r.person_id, type: r.type, date: r.event_date, place: r.place, byWhom: r.by_whom, notes: r.notes, elsewhere: r.elsewhere,
		name: `${r.preferred_name ?? r.first_name} ${r.last_name}`
	}));
}

// ---------------------------------------------------------------------------
// Saved lists: named filters for the people list.
// ---------------------------------------------------------------------------

export const savedListSchema = z.object({ name: z.string().trim().min(1).max(80), filters: listFiltersSchema, shared: z.boolean().default(true) });

export async function listSavedLists(actor: Actor | null) {
	const a = requireAny(actor, 'people.view');
	return db
		.select()
		.from(schema.savedList)
		.where(or(eq(schema.savedList.shared, true), eq(schema.savedList.ownerUserId, a.userId)))
		.orderBy(schema.savedList.name);
}

export async function createSavedList(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'people.view');
	const data = savedListSchema.parse(input);
	return db.transaction(async (tx) => {
		const [row] = await tx.insert(schema.savedList).values({ ...data, ownerUserId: a.userId }).returning();
		await audit(tx, a, { action: 'create', entity: 'saved_list', entityId: row.id, after: row });
		return row;
	});
}

export async function getSavedList(actor: Actor | null, id: string) {
	const a = requireAny(actor, 'people.view');
	const [row] = await db
		.select()
		.from(schema.savedList)
		.where(and(eq(schema.savedList.id, id), or(eq(schema.savedList.shared, true), eq(schema.savedList.ownerUserId, a.userId))));
	if (!row) error(404, 'List not found.');
	return row;
}

export async function deleteSavedList(actor: Actor | null, id: string) {
	const a = requireAny(actor, 'people.view');
	return db.transaction(async (tx) => {
		const [before] = await tx.select().from(schema.savedList).where(eq(schema.savedList.id, id));
		if (!before) error(404, 'List not found.');
		if (before.ownerUserId !== a.userId && !can(a, 'people.edit')) error(403, 'Only the person who saved this list can remove it.');
		await tx.delete(schema.savedList).where(eq(schema.savedList.id, id));
		await audit(tx, a, { action: 'delete', entity: 'saved_list', entityId: id, before });
		return { ok: true };
	});
}

/**
 * The last few changes to people, households and the church book, for the dashboard. Each names the
 * record ("updated Caleb Demoford") and links to it while it still exists. Only these entities and
 * actions are read, so MCP tool calls (action "mcp") never show here; the Settings audit log has them.
 */
export async function recentChanges(actor: Actor | null, limit = 8) {
	requireAny(actor, 'people.view');
	const rows = await db
		.select({ at: schema.auditLog.at, userName: schema.auditLog.userName, action: schema.auditLog.action, entity: schema.auditLog.entity, entityId: schema.auditLog.entityId, meta: schema.auditLog.meta })
		.from(schema.auditLog)
		.where(sql`${schema.auditLog.entity} in ('person', 'household', 'membership_event') and ${schema.auditLog.action} in ('create', 'update', 'move', 'delete')`)
		.orderBy(desc(schema.auditLog.id))
		.limit(limit);
	const personOf = (r: (typeof rows)[number]) => (r.entity === 'person' ? r.entityId : r.entity === 'membership_event' ? ((r.meta as { personId?: string } | null)?.personId ?? null) : null);
	const uuid = /^[0-9a-f-]{36}$/i;
	const pids = [...new Set(rows.map(personOf).filter((x): x is string => !!x && uuid.test(x)))];
	const hids = [...new Set(rows.filter((r) => r.entity === 'household').map((r) => r.entityId).filter((x): x is string => !!x && uuid.test(x)))];
	const people = pids.length ? await db.select({ id: schema.person.id, first: schema.person.firstName, pref: schema.person.preferredName, last: schema.person.lastName, deletedAt: schema.person.deletedAt }).from(schema.person).where(inArray(schema.person.id, pids)) : [];
	const households = hids.length ? await db.select({ id: schema.household.id, name: schema.household.name, deletedAt: schema.household.deletedAt }).from(schema.household).where(inArray(schema.household.id, hids)) : [];
	const VERB: Record<string, string> = { create: 'added', update: 'updated', move: 'moved', delete: 'removed' };
	return rows.map((r) => {
		const pid = personOf(r);
		const p = pid ? people.find((x) => x.id === pid) : undefined;
		const h = r.entity === 'household' ? households.find((x) => x.id === r.entityId) : undefined;
		const label = (r.meta as { label?: string } | null)?.label;
		const name = p ? `${p.pref ?? p.first} ${p.last}` : h ? h.name : r.entity === 'household' ? 'a household' : 'a person';
		const href = p && !p.deletedAt ? `/members/${p.id}` : h && !h.deletedAt ? `/households/${h.id}` : null;
		// A church book entry: "recorded Received by letter for Caleb Demoford".
		const verb = r.entity === 'membership_event' ? (r.action === 'delete' ? `removed ${label ?? 'a church book entry'} for` : r.action === 'update' ? `changed ${label ?? 'a church book entry'} for` : `recorded ${label ?? 'a church book entry'} for`) : (VERB[r.action] ?? r.action);
		return { at: r.at, userName: r.userName, verb, name, href };
	});
}

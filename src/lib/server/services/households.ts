import { error } from '@sveltejs/kit';
import { splitTagSearch, parseTagParam } from '#lib/tags';
import { tagFilterSql, tagsFor } from './tags';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../db';
import { audit } from '../audit';
import { requireAny, type Actor } from '../actor';
import { optText, reqText, statusSql } from './common';

export const householdInput = z.object({
	name: reqText(120),
	address1: optText(200),
	address2: optText(200),
	city: optText(100),
	state: optText(40),
	postalCode: optText(20),
	homePhone: optText(40),
	notes: optText(2000)
});

export async function listHouseholds(actor: Actor | null, opts: { q?: string; tags?: string; tagMode?: 'all' | 'any' } = {}) {
	requireAny(actor, 'people.view');
	const search = splitTagSearch(opts.q);
	const q = search.text || undefined;
	const tagWhere = tagFilterSql('household', 'h', [...parseTagParam(opts.tags), ...search.tags], opts.tagMode ?? 'all');
	const rows = await db.execute<{
		id: string; name: string; address1: string | null; city: string | null; state: string | null; postal_code: string | null;
		home_phone: string | null; photo_key: string | null; members: number; people: { id: string; name: string }[] | null;
	}>(sql`
		select h.id, h.name, h.address1, h.city, h.state, h.postal_code, h.home_phone, h.photo_key,
			(select count(*)::int from person p where p.household_id = h.id and p.deleted_at is null) as members,
			(select json_agg(json_build_object('id', p.id, 'name', coalesce(p.preferred_name, p.first_name)) order by
				case p.household_role when 'head' then 0 when 'spouse' then 1 when 'child' then 3 else 2 end, p.birth_date nulls last)
				from person p where p.household_id = h.id and p.deleted_at is null) as people
		from household h
		where h.deleted_at is null ${tagWhere ? sql`and ${tagWhere}` : sql``} ${q ? sql`and (h.name ilike ${'%' + q + '%'} or h.address1 ilike ${'%' + q + '%'} or h.home_phone ilike ${'%' + q + '%'})` : sql``}
		order by h.name`);
	const tags = await tagsFor('household', rows.rows.map((r) => r.id));
	return rows.rows.map((r) => ({
		tags: tags.get(r.id) ?? [],
		id: r.id, name: r.name, address1: r.address1, city: r.city, state: r.state, postalCode: r.postal_code,
		homePhone: r.home_phone, photoKey: r.photo_key, members: r.members, people: r.people ?? []
	}));
}

export async function getHousehold(actor: Actor | null, id: string) {
	requireAny(actor, 'people.view');
	const [h] = await db.select().from(schema.household).where(and(eq(schema.household.id, id), isNull(schema.household.deletedAt)));
	if (!h) error(404, 'Household not found.');
	const members = await db.execute<{
		id: string; first_name: string; last_name: string; preferred_name: string | null; household_role: string;
		birth_date: string | null; status: string; photo_key: string | null; mobile_phone: string | null; email: string | null;
	}>(sql`select p.id, p.first_name, p.last_name, p.preferred_name, p.household_role, p.birth_date, p.photo_key, p.mobile_phone, p.email,
		${statusSql()} as status
		from person p where p.household_id = ${id} and p.deleted_at is null
		order by case p.household_role when 'head' then 0 when 'spouse' then 1 when 'child' then 3 else 2 end, p.birth_date nulls last`);
	return {
		...h,
		members: members.rows.map((m) => ({
			id: m.id, firstName: m.first_name, lastName: m.last_name, preferredName: m.preferred_name, householdRole: m.household_role,
			birthDate: m.birth_date, status: m.status, photoKey: m.photo_key, mobilePhone: m.mobile_phone, email: m.email
		}))
	};
}

export async function createHousehold(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'people.edit');
	const data = householdInput.parse(input);
	return db.transaction(async (tx) => {
		const [row] = await tx.insert(schema.household).values(data).returning();
		await audit(tx, a, { action: 'create', entity: 'household', entityId: row.id, after: row });
		return row;
	});
}

export async function updateHousehold(actor: Actor | null, id: string, input: unknown) {
	const a = requireAny(actor, 'people.edit');
	const data = householdInput.partial().parse(input);
	return db.transaction(async (tx) => {
		const [before] = await tx.select().from(schema.household).where(and(eq(schema.household.id, id), isNull(schema.household.deletedAt)));
		if (!before) error(404, 'Household not found.');
		const [after] = await tx.update(schema.household).set({ ...data, updatedAt: new Date() }).where(eq(schema.household.id, id)).returning();
		await audit(tx, a, { action: 'update', entity: 'household', entityId: id, before, after });
		return after;
	});
}

/** Soft delete. Only an empty household can be removed. */
export async function deleteHousehold(actor: Actor | null, id: string) {
	const a = requireAny(actor, 'people.edit');
	return db.transaction(async (tx) => {
		const [before] = await tx.select().from(schema.household).where(and(eq(schema.household.id, id), isNull(schema.household.deletedAt)));
		if (!before) error(404, 'Household not found.');
		const [{ n }] = await tx
			.select({ n: sql<number>`count(*)::int` })
			.from(schema.person)
			.where(and(eq(schema.person.householdId, id), isNull(schema.person.deletedAt)));
		if (n > 0) error(409, 'Move everyone out of this household before removing it.');
		const [after] = await tx.update(schema.household).set({ deletedAt: new Date() }).where(eq(schema.household.id, id)).returning();
		await audit(tx, a, { action: 'delete', entity: 'household', entityId: id, before, after });
		return { ok: true };
	});
}

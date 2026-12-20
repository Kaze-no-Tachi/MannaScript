/**
 * Tags on people and households. Anyone with people.view sees them; people.edit adds and removes them;
 * administrators (admin.settings) rename and merge them. Every change writes an audit row. Tags are not
 * private: pastoral notes are the place for anything private.
 */
import { error } from '@sveltejs/kit';
import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema, type Q } from '../db';
import { audit } from '../audit';
import { requireAny, type Actor } from '../actor';
import { cleanTagName, tagKey } from '#lib/tags';

const tagName = z.string().transform(cleanTagName).pipe(z.string().min(1, 'Type a tag.').max(40, 'Keep tags under 40 characters.'));

/** The tag for a name: the existing one (by key), or a new one kept as typed. */
export async function findOrCreateTag(q: Q, name: string) {
	const clean = tagName.parse(name);
	const key = tagKey(clean);
	const [found] = await q.select().from(schema.tag).where(eq(schema.tag.nameKey, key));
	if (found) return { tag: found, created: false };
	const [row] = await q.insert(schema.tag).values({ name: clean, nameKey: key }).onConflictDoNothing().returning();
	if (row) return { tag: row, created: true };
	const [again] = await q.select().from(schema.tag).where(eq(schema.tag.nameKey, key));
	return { tag: again, created: false };
}

export async function listTags(actor: Actor | null) {
	requireAny(actor, 'people.view');
	const rows = await db.execute<{ id: string; name: string; people: number; households: number }>(sql`
		select t.id, t.name,
			(select count(*)::int from person_tag pt join person p on p.id = pt.person_id where pt.tag_id = t.id and p.deleted_at is null) as people,
			(select count(*)::int from household_tag ht join household h on h.id = ht.household_id where ht.tag_id = t.id and h.deleted_at is null) as households
		from tag t order by lower(t.name)`);
	return rows.rows;
}

type Target = { kind: 'person' | 'household'; id: string };

async function requireTarget(q: Q, t: Target) {
	const table = t.kind === 'person' ? schema.person : schema.household;
	const [row] = await q.select({ id: table.id }).from(table).where(and(eq(table.id, t.id), sql`${table.deletedAt} is null`));
	if (!row) error(404, t.kind === 'person' ? 'Person not found.' : 'Household not found.');
}

async function addOne(tx: Q, a: Actor, t: Target, tagId: string, tagLabel: string) {
	const inserted =
		t.kind === 'person'
			? await tx.insert(schema.personTag).values({ personId: t.id, tagId, addedBy: a.userId }).onConflictDoNothing().returning()
			: await tx.insert(schema.householdTag).values({ householdId: t.id, tagId, addedBy: a.userId }).onConflictDoNothing().returning();
	if (inserted.length) await audit(tx, a, { action: 'create', entity: `${t.kind}_tag`, entityId: t.id, after: { tag: tagLabel, tagId }, meta: { [`${t.kind}Id`]: t.id } });
	return inserted.length > 0;
}

async function removeOne(tx: Q, a: Actor, t: Target, tagId: string, tagLabel: string) {
	const removed =
		t.kind === 'person'
			? await tx.delete(schema.personTag).where(and(eq(schema.personTag.personId, t.id), eq(schema.personTag.tagId, tagId))).returning()
			: await tx.delete(schema.householdTag).where(and(eq(schema.householdTag.householdId, t.id), eq(schema.householdTag.tagId, tagId))).returning();
	if (removed.length) await audit(tx, a, { action: 'delete', entity: `${t.kind}_tag`, entityId: t.id, before: { tag: tagLabel, tagId }, meta: { [`${t.kind}Id`]: t.id } });
	return removed.length > 0;
}

export async function addTag(actor: Actor | null, t: Target, input: unknown) {
	const a = requireAny(actor, 'people.edit');
	const { name } = z.object({ name: z.string() }).parse(input);
	return db.transaction(async (tx) => {
		await requireTarget(tx, t);
		const { tag } = await findOrCreateTag(tx, name);
		const added = await addOne(tx, a, t, tag.id, tag.name);
		return { tag: { id: tag.id, name: tag.name }, added };
	});
}

export async function removeTag(actor: Actor | null, t: Target, tagId: string) {
	const a = requireAny(actor, 'people.edit');
	if (!z.string().uuid().safeParse(tagId).success) error(404, 'Tag not found.');
	return db.transaction(async (tx) => {
		const [tag] = await tx.select().from(schema.tag).where(eq(schema.tag.id, tagId));
		if (!tag) error(404, 'Tag not found.');
		const removed = await removeOne(tx, a, t, tag.id, tag.name);
		if (!removed) error(404, 'That tag is not on this record.');
		return { ok: true };
	});
}

export const bulkSchema = z.object({
	action: z.enum(['add', 'remove']),
	name: z.string(),
	personIds: z.array(z.string().uuid()).max(2000).default([]),
	householdIds: z.array(z.string().uuid()).max(2000).default([])
});

/** Add or remove one tag on many rows at once (one audit row for each row changed). */
export async function bulkTag(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'people.edit');
	const d = bulkSchema.parse(input);
	if (!d.personIds.length && !d.householdIds.length) error(400, 'Pick at least one row.');
	return db.transaction(async (tx) => {
		let tag: typeof schema.tag.$inferSelect | undefined;
		if (d.action === 'add') tag = (await findOrCreateTag(tx, d.name)).tag;
		else [tag] = await tx.select().from(schema.tag).where(eq(schema.tag.nameKey, tagKey(d.name)));
		if (!tag) error(404, 'No tag has that name.');
		let changed = 0;
		const people = d.personIds.length ? await tx.select({ id: schema.person.id }).from(schema.person).where(and(inArray(schema.person.id, d.personIds), sql`${schema.person.deletedAt} is null`)) : [];
		const households = d.householdIds.length ? await tx.select({ id: schema.household.id }).from(schema.household).where(and(inArray(schema.household.id, d.householdIds), sql`${schema.household.deletedAt} is null`)) : [];
		for (const p of people) changed += Number(d.action === 'add' ? await addOne(tx, a, { kind: 'person', id: p.id }, tag.id, tag.name) : await removeOne(tx, a, { kind: 'person', id: p.id }, tag.id, tag.name));
		for (const h of households) changed += Number(d.action === 'add' ? await addOne(tx, a, { kind: 'household', id: h.id }, tag.id, tag.name) : await removeOne(tx, a, { kind: 'household', id: h.id }, tag.id, tag.name));
		return { tag: { id: tag.id, name: tag.name }, changed };
	});
}

/** Rename a tag (admin.settings). Renaming onto another tag's name is a merge, so it is refused here. */
export async function renameTag(actor: Actor | null, id: string, input: unknown) {
	const a = requireAny(actor, 'admin.settings');
	const { name } = z.object({ name: tagName }).parse(input);
	if (!z.string().uuid().safeParse(id).success) error(404, 'Tag not found.');
	return db.transaction(async (tx) => {
		const [before] = await tx.select().from(schema.tag).where(eq(schema.tag.id, id));
		if (!before) error(404, 'Tag not found.');
		const [clash] = await tx.select().from(schema.tag).where(and(eq(schema.tag.nameKey, tagKey(name)), sql`${schema.tag.id} <> ${id}`));
		if (clash) error(409, `"${clash.name}" already exists. Merge the two instead.`);
		const [after] = await tx.update(schema.tag).set({ name, nameKey: tagKey(name) }).where(eq(schema.tag.id, id)).returning();
		await audit(tx, a, { action: 'update', entity: 'tag', entityId: id, before, after });
		return after;
	});
}

/** Merge one tag into another: every person and household keeps the surviving tag, and the other is removed. */
export async function mergeTag(actor: Actor | null, id: string, input: unknown) {
	const a = requireAny(actor, 'admin.settings');
	const { into } = z.object({ into: z.string().uuid('Pick the tag to keep.') }).parse(input);
	if (id === into) error(400, 'Pick a different tag to keep.');
	return db.transaction(async (tx) => {
		const [from] = await tx.select().from(schema.tag).where(eq(schema.tag.id, id));
		const [keep] = await tx.select().from(schema.tag).where(eq(schema.tag.id, into));
		if (!from || !keep) error(404, 'Tag not found.');
		await tx.execute(sql`insert into person_tag (person_id, tag_id, added_by, added_at) select person_id, ${keep.id}, added_by, added_at from person_tag where tag_id = ${from.id} on conflict do nothing`);
		await tx.execute(sql`insert into household_tag (household_id, tag_id, added_by, added_at) select household_id, ${keep.id}, added_by, added_at from household_tag where tag_id = ${from.id} on conflict do nothing`);
		const movedPeople = await tx.delete(schema.personTag).where(eq(schema.personTag.tagId, from.id)).returning();
		const movedHouseholds = await tx.delete(schema.householdTag).where(eq(schema.householdTag.tagId, from.id)).returning();
		await tx.delete(schema.tag).where(eq(schema.tag.id, from.id));
		await audit(tx, a, { action: 'update', entity: 'tag', entityId: keep.id, before: { merged: from }, after: keep, meta: { mergedFrom: from.name, people: movedPeople.length, households: movedHouseholds.length } });
		return { kept: keep, people: movedPeople.length, households: movedHouseholds.length };
	});
}

/** Tags on these people or households, for pills on list rows. */
export async function tagsFor(kind: 'person' | 'household', ids: string[]) {
	if (!ids.length) return new Map<string, { id: string; name: string }[]>();
	const rows =
		kind === 'person'
			? await db.execute<{ owner: string; id: string; name: string }>(sql`select pt.person_id as owner, t.id, t.name from person_tag pt join tag t on t.id = pt.tag_id where pt.person_id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)}) order by lower(t.name)`)
			: await db.execute<{ owner: string; id: string; name: string }>(sql`select ht.household_id as owner, t.id, t.name from household_tag ht join tag t on t.id = ht.tag_id where ht.household_id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)}) order by lower(t.name)`);
	const out = new Map<string, { id: string; name: string }[]>();
	for (const r of rows.rows) out.set(r.owner, [...(out.get(r.owner) ?? []), { id: r.id, name: r.name }]);
	return out;
}

/**
 * The tag filter for a list: rows (alias p for people, h for households) carrying all, or any, of the
 * tags named. An unknown tag name matches nothing.
 */
export function tagFilterSql(kind: 'person' | 'household', alias: string, names: string[], mode: 'all' | 'any' = 'all'): SQL | null {
	const keys = [...new Set(names.map(tagKey).filter(Boolean))];
	if (!keys.length) return null;
	const join = kind === 'person' ? sql.raw(`person_tag x join tag t on t.id = x.tag_id where x.person_id = ${alias}.id`) : sql.raw(`household_tag x join tag t on t.id = x.tag_id where x.household_id = ${alias}.id`);
	if (mode === 'any') return sql`exists (select 1 from ${join} and t.name_key in (${sql.join(keys.map((k) => sql`${k}`), sql`, `)}))`;
	return sql.join(keys.map((k) => sql`exists (select 1 from ${join} and t.name_key = ${k})`), sql` and `);
}

// ---------------------------------------------------------------------------
// Settings: tags in the printed directory (off by default)
// ---------------------------------------------------------------------------

export async function tagSettings() {
	const [row] = await db.select().from(schema.setting).where(eq(schema.setting.key, 'tags'));
	return { inPrintedDirectory: Boolean((row?.value as { inPrintedDirectory?: boolean } | undefined)?.inPrintedDirectory) };
}

export async function updateTagSettings(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'admin.settings');
	const after = z.object({ inPrintedDirectory: z.boolean() }).parse(input);
	const before = await tagSettings();
	await db.transaction(async (tx) => {
		await tx.insert(schema.setting).values({ key: 'tags', value: after }).onConflictDoUpdate({ target: schema.setting.key, set: { value: after, updatedAt: sql`now()` } });
		await audit(tx, a, { action: 'update', entity: 'setting', entityId: 'tags', before, after });
	});
	return after;
}

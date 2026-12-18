import { error } from '@sveltejs/kit';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema, type Q } from '../db';
import { audit } from '../audit';
import { requireAny, type Actor } from '../actor';
import { isoDate } from './common';

export const customFieldInput = z.object({
	label: z.string().trim().min(1).max(80),
	type: z.enum(['text', 'date', 'boolean', 'choice']),
	choices: z.array(z.string().trim().min(1).max(80)).max(50).default([]),
	sortOrder: z.number().int().default(0),
	active: z.boolean().default(true)
});

export async function listCustomFields(actor: Actor | null, q: Q = db) {
	requireAny(actor, 'people.view', 'people.class', 'admin.settings');
	return q.select().from(schema.customField).orderBy(asc(schema.customField.sortOrder), asc(schema.customField.label));
}

function keyFor(label: string) {
	return label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'field';
}

export async function createCustomField(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'admin.settings');
	const data = customFieldInput.parse(input);
	if (data.type === 'choice' && !data.choices.length) error(400, 'A choice field needs at least one choice.');
	return db.transaction(async (tx) => {
		let key = keyFor(data.label);
		const [dupe] = await tx.select().from(schema.customField).where(eq(schema.customField.key, key));
		if (dupe) key += '_' + Math.random().toString(36).slice(2, 5);
		const [row] = await tx.insert(schema.customField).values({ ...data, key }).returning();
		await audit(tx, a, { action: 'create', entity: 'custom_field', entityId: row.id, after: row });
		return row;
	});
}

export async function updateCustomField(actor: Actor | null, id: string, input: unknown) {
	const a = requireAny(actor, 'admin.settings');
	const data = customFieldInput.partial().parse(input);
	return db.transaction(async (tx) => {
		const [before] = await tx.select().from(schema.customField).where(eq(schema.customField.id, id));
		if (!before) error(404, 'Field not found.');
		// The type is fixed once people may have values for it.
		const [after] = await tx.update(schema.customField).set({ ...data, type: before.type }).where(eq(schema.customField.id, id)).returning();
		await audit(tx, a, { action: 'update', entity: 'custom_field', entityId: id, before, after });
		return after;
	});
}

export async function deleteCustomField(actor: Actor | null, id: string) {
	const a = requireAny(actor, 'admin.settings');
	return db.transaction(async (tx) => {
		const [before] = await tx.select().from(schema.customField).where(eq(schema.customField.id, id));
		if (!before) error(404, 'Field not found.');
		// Fields are retired, not removed, so values already recorded stay readable in exports.
		const [after] = await tx.update(schema.customField).set({ active: false }).where(eq(schema.customField.id, id)).returning();
		await audit(tx, a, { action: 'delete', entity: 'custom_field', entityId: id, before, after });
		return { ok: true };
	});
}

/** Checks custom values against the field definitions. Unknown keys and wrong types are refused. */
export async function validateCustom(q: Q, values: Record<string, unknown>): Promise<Record<string, string | boolean | null>> {
	const fields = await q.select().from(schema.customField);
	const byKey = new Map(fields.map((f) => [f.key, f]));
	const out: Record<string, string | boolean | null> = {};
	for (const [k, v] of Object.entries(values)) {
		const f = byKey.get(k);
		if (!f) error(400, `Unknown custom field: ${k}`);
		if (v === null || v === '' || v === undefined) {
			out[k] = null;
			continue;
		}
		switch (f.type) {
			case 'text':
				if (typeof v !== 'string' || v.length > 500) error(400, `${f.label} must be text.`);
				out[k] = v.trim();
				break;
			case 'date':
				if (typeof v !== 'string' || !isoDate.safeParse(v).success) error(400, `${f.label} must be a date (YYYY-MM-DD).`);
				out[k] = v;
				break;
			case 'boolean':
				if (typeof v === 'boolean') out[k] = v;
				else if (v === 'true' || v === 'yes') out[k] = true;
				else if (v === 'false' || v === 'no') out[k] = false;
				else error(400, `${f.label} must be yes or no.`);
				break;
			case 'choice':
				if (typeof v !== 'string' || !f.choices.includes(v)) error(400, `${f.label} must be one of: ${f.choices.join(', ')}.`);
				out[k] = v;
				break;
		}
	}
	return out;
}

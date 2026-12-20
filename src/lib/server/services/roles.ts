import { error } from '@sveltejs/kit';
import { eq, sql, count } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../db';
import { audit } from '../audit';
import { requireAny, type Actor } from '../actor';
import {
	MATRIX,
	BUILTIN_ROLE_KEYS,
	ALL_PERMISSIONS,
	builtinPermissions,
	defaultIdleMinutes,
	hasGivingPermission,
	GIVING_IDLE_MINUTES,
	type Permission
} from '#lib/permissions';

const DESCRIPTIONS: Record<string, string> = {
	administrator: 'Technical role: users, settings, backups. No giving or pastoral notes.',
	pastor: 'Members, spiritual records, pastoral notes, giving history.',
	clerk: 'Keeps the church book: members, membership events, spiritual records.',
	treasurer: 'Giving units, envelope numbers, funds and giving history.',
	counter: 'Counts offerings and enters the gifts; sees only the offering they are entering.',
	superintendent: 'Sunday school, with read access to members.',
	teacher: 'Their own class only.',
	deacon: 'Read-only members and spiritual records.',
	visitation: 'Soul-winning and visitation: sees people, records visits. No giving, no pastoral notes.',
	usher: 'Enters the head count at each service. Nothing else.'
};

/** Creates or refreshes the built-in roles from the PRD matrix. Built-ins cannot be edited in the app. */
export async function ensureBuiltinRoles() {
	for (const key of BUILTIN_ROLE_KEYS) {
		const perms = builtinPermissions(key);
		await db
			.insert(schema.role)
			.values({
				key,
				name: MATRIX[key].name,
				description: DESCRIPTIONS[key],
				builtin: true,
				permissions: perms,
				idleTimeoutMinutes: defaultIdleMinutes(perms)
			})
			.onConflictDoUpdate({
				target: schema.role.key,
				set: { name: MATRIX[key].name, description: DESCRIPTIONS[key], builtin: true, permissions: perms, updatedAt: sql`now()` }
			});
	}
}

export async function listRoles(actor: Actor | null) {
	requireAny(actor, 'admin.users');
	const rows = await db
		.select({
			id: schema.role.id,
			key: schema.role.key,
			name: schema.role.name,
			description: schema.role.description,
			builtin: schema.role.builtin,
			clonedFrom: schema.role.clonedFrom,
			permissions: schema.role.permissions,
			idleTimeoutMinutes: schema.role.idleTimeoutMinutes,
			users: sql<number>`(select count(*)::int from user_role ur where ur.role_id = ${schema.role.id})`
		})
		.from(schema.role)
		.orderBy(sql`${schema.role.builtin} desc`, schema.role.name);
	return rows;
}

const permList = z.array(z.enum(ALL_PERMISSIONS as [Permission, ...Permission[]])).max(ALL_PERMISSIONS.length);

export const roleCreateSchema = z.object({
	name: z.string().trim().min(2).max(60),
	cloneFrom: z.string().min(1),
	description: z.string().trim().max(200).optional(),
	permissions: permList.optional(),
	idleTimeoutMinutes: z.number().int().min(5).max(24 * 60).optional()
});

function slug(s: string) {
	return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
}

function idleFor(perms: string[], requested?: number) {
	const m = requested ?? defaultIdleMinutes(perms);
	// Giving roles never get a longer idle timeout than 30 minutes.
	return hasGivingPermission(perms) ? Math.min(m, GIVING_IDLE_MINUTES) : m;
}

export async function createCustomRole(actor: Actor | null, input: z.infer<typeof roleCreateSchema>) {
	const a = requireAny(actor, 'admin.users');
	const data = roleCreateSchema.parse(input);
	const [source] = await db.select().from(schema.role).where(eq(schema.role.key, data.cloneFrom));
	if (!source) error(400, 'Pick a role to copy.');
	const perms = data.permissions ?? source.permissions;
	let key = 'custom-' + slug(data.name);
	const [{ n }] = await db.select({ n: count() }).from(schema.role).where(eq(schema.role.key, key));
	if (n > 0) key += '-' + Math.random().toString(36).slice(2, 6);
	return db.transaction(async (tx) => {
		const [row] = await tx
			.insert(schema.role)
			.values({
				key,
				name: data.name,
				description: data.description ?? `Copy of ${source.name}`,
				builtin: false,
				clonedFrom: source.key,
				permissions: perms,
				idleTimeoutMinutes: idleFor(perms, data.idleTimeoutMinutes ?? source.idleTimeoutMinutes)
			})
			.returning();
		await audit(tx, a, { action: 'create', entity: 'role', entityId: row.id, after: row });
		return row;
	});
}

export const roleUpdateSchema = z.object({
	name: z.string().trim().min(2).max(60).optional(),
	description: z.string().trim().max(200).optional(),
	permissions: permList.optional(),
	idleTimeoutMinutes: z.number().int().min(5).max(24 * 60).optional()
});

export async function updateRole(actor: Actor | null, id: string, input: z.infer<typeof roleUpdateSchema>) {
	const a = requireAny(actor, 'admin.users');
	const data = roleUpdateSchema.parse(input);
	return db.transaction(async (tx) => {
		const [before] = await tx.select().from(schema.role).where(eq(schema.role.id, id));
		if (!before) error(404, 'Role not found.');
		if (before.builtin) error(409, 'Built-in roles cannot be changed. Copy it into a custom role instead.');
		const perms = data.permissions ?? before.permissions;
		const [after] = await tx
			.update(schema.role)
			.set({
				name: data.name ?? before.name,
				description: data.description ?? before.description,
				permissions: perms,
				idleTimeoutMinutes: idleFor(perms, data.idleTimeoutMinutes ?? before.idleTimeoutMinutes),
				updatedAt: new Date()
			})
			.where(eq(schema.role.id, id))
			.returning();
		await audit(tx, a, { action: 'update', entity: 'role', entityId: id, before, after });
		return after;
	});
}

export async function deleteRole(actor: Actor | null, id: string) {
	const a = requireAny(actor, 'admin.users');
	return db.transaction(async (tx) => {
		const [before] = await tx.select().from(schema.role).where(eq(schema.role.id, id));
		if (!before) error(404, 'Role not found.');
		if (before.builtin) error(409, 'Built-in roles cannot be deleted.');
		const [{ n }] = await tx.select({ n: count() }).from(schema.userRole).where(eq(schema.userRole.roleId, id));
		if (n > 0) error(409, 'Remove this role from every user first.');
		await tx.delete(schema.role).where(eq(schema.role.id, id));
		await audit(tx, a, { action: 'delete', entity: 'role', entityId: id, before });
		return { ok: true };
	});
}

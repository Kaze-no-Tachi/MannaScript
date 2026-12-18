import { error } from '@sveltejs/kit';
import { and, eq, inArray, isNull, gt, sql } from 'drizzle-orm';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db, schema, type Q } from '../db';
import { audit } from '../audit';
import { requireAny, type Actor } from '../actor';
import { hashPassword } from '../password';
import { config } from '../config';
import { isMailConfigured, sendMail } from '../mail';

const RESET_HOURS = 48;

export async function listUsers(actor: Actor | null) {
	requireAny(actor, 'admin.users');
	const users = await db
		.select({
			id: schema.user.id,
			name: schema.user.name,
			email: schema.user.email,
			active: schema.user.active,
			twoFactorEnabled: schema.user.twoFactorEnabled,
			twoFactorRequired: schema.user.twoFactorRequired,
			personId: schema.user.personId,
			createdAt: schema.user.createdAt
		})
		.from(schema.user)
		.orderBy(schema.user.name);
	const roles = await db
		.select({ userId: schema.userRole.userId, key: schema.role.key, name: schema.role.name })
		.from(schema.userRole)
		.innerJoin(schema.role, eq(schema.role.id, schema.userRole.roleId));
	const google = new Set((await db.select({ userId: schema.account.userId }).from(schema.account).where(eq(schema.account.providerId, 'google'))).map((r) => r.userId));
	const pk = await db.execute<{ user_id: string; n: number }>(sql`select user_id, count(*)::int as n from passkey group by user_id`);
	const pkCount = new Map(pk.rows.map((r) => [r.user_id, r.n]));
	return users.map((u) => ({
		...u,
		roles: roles.filter((r) => r.userId === u.id).map((r) => ({ key: r.key, name: r.name })),
		google: google.has(u.id),
		passkeys: pkCount.get(u.id) ?? 0
	}));
}

async function roleIds(q: Q, keys: string[]) {
	if (!keys.length) return [];
	const rows = await q.select({ id: schema.role.id, key: schema.role.key }).from(schema.role).where(inArray(schema.role.key, keys));
	if (rows.length !== new Set(keys).size) error(400, 'Unknown role.');
	return rows;
}

/** Creates a user with an email and password login. No permission check: callers check. */
export async function insertUser(
	q: Q,
	input: { name: string; email: string; password?: string | null; roleKeys: string[]; personId?: string | null; twoFactorRequired?: boolean },
	grantedBy: string | null
) {
	const email = input.email.trim().toLowerCase();
	const [existing] = await q.select({ id: schema.user.id }).from(schema.user).where(eq(schema.user.email, email));
	if (existing) error(409, 'A user with that email already exists.');
	const id = randomUUID();
	const [u] = await q
		.insert(schema.user)
		.values({ id, name: input.name.trim(), email, emailVerified: true, personId: input.personId ?? null, twoFactorRequired: input.twoFactorRequired ?? false })
		.returning();
	await q.insert(schema.account).values({
		id: randomUUID(),
		accountId: id,
		providerId: 'credential',
		userId: id,
		// Without a password the account cannot sign in until a reset link is used.
		password: input.password ? await hashPassword(input.password) : null
	});
	const roles = await roleIds(q, input.roleKeys);
	if (roles.length) {
		await q.insert(schema.userRole).values(roles.map((r) => ({ userId: id, roleId: r.id, grantedBy })));
	}
	return { ...u, roles: roles.map((r) => r.key) };
}

export const userCreateSchema = z.object({
	name: z.string().trim().min(1).max(120),
	email: z.string().trim().email().max(200),
	password: z.string().min(10).max(200).optional().nullable(),
	roleKeys: z.array(z.string()).default([]),
	personId: z.string().uuid().optional().nullable(),
	twoFactorRequired: z.boolean().optional()
});

export async function createUser(actor: Actor | null, input: z.infer<typeof userCreateSchema>) {
	const a = requireAny(actor, 'admin.users');
	const data = userCreateSchema.parse(input);
	const result = await db.transaction(async (tx) => {
		const u = await insertUser(tx, data, a.userId);
		await audit(tx, a, {
			action: 'create',
			entity: 'user',
			entityId: u.id,
			after: { id: u.id, name: u.name, email: u.email, roles: u.roles, active: u.active, twoFactorRequired: u.twoFactorRequired }
		});
		return u;
	});
	let resetLink: string | null = null;
	if (!data.password) resetLink = (await createResetLink(a, result.id)).url;
	return { user: result, resetLink };
}

export const userUpdateSchema = z.object({
	name: z.string().trim().min(1).max(120).optional(),
	active: z.boolean().optional(),
	roleKeys: z.array(z.string()).optional(),
	personId: z.string().uuid().nullable().optional(),
	twoFactorRequired: z.boolean().optional()
});

async function snapshotUser(q: Q, id: string) {
	const [u] = await q.select().from(schema.user).where(eq(schema.user.id, id));
	if (!u) return null;
	const roles = await q
		.select({ key: schema.role.key })
		.from(schema.userRole)
		.innerJoin(schema.role, eq(schema.role.id, schema.userRole.roleId))
		.where(eq(schema.userRole.userId, id));
	return { id: u.id, name: u.name, email: u.email, active: u.active, personId: u.personId, twoFactorEnabled: u.twoFactorEnabled, twoFactorRequired: u.twoFactorRequired, roles: roles.map((r) => r.key).sort() };
}

export async function updateUser(actor: Actor | null, id: string, input: z.infer<typeof userUpdateSchema>) {
	const a = requireAny(actor, 'admin.users');
	const data = userUpdateSchema.parse(input);
	return db.transaction(async (tx) => {
		const before = await snapshotUser(tx, id);
		if (!before) error(404, 'User not found.');
		await tx
			.update(schema.user)
			.set({
				...(data.name !== undefined ? { name: data.name } : {}),
				...(data.active !== undefined ? { active: data.active } : {}),
				...(data.personId !== undefined ? { personId: data.personId } : {}),
				...(data.twoFactorRequired !== undefined ? { twoFactorRequired: data.twoFactorRequired } : {}),
				updatedAt: new Date()
			})
			.where(eq(schema.user.id, id));
		if (data.roleKeys) {
			const roles = await roleIds(tx, data.roleKeys);
			await tx.delete(schema.userRole).where(eq(schema.userRole.userId, id));
			if (roles.length) await tx.insert(schema.userRole).values(roles.map((r) => ({ userId: id, roleId: r.id, grantedBy: a.userId })));
		}
		// Never leave the church without someone who can manage users.
		const [{ n }] = await tx.execute<{ n: number }>(sql`
			select count(distinct u.id)::int as n from "user" u
			join user_role ur on ur.user_id = u.id join role r on r.id = ur.role_id
			where u.active and 'admin.users' = any(r.permissions)`).then((r) => r.rows);
		if (n === 0) error(409, 'At least one active user must keep the Administrator role.');
		if (data.active === false) await tx.delete(schema.session).where(eq(schema.session.userId, id));
		const after = await snapshotUser(tx, id);
		await audit(tx, a, { action: 'update', entity: 'user', entityId: id, before, after });
		return after;
	});
}

function tokenHash(token: string) {
	return createHash('sha256').update(token).digest('hex');
}

/**
 * Admin-generated password reset link. Shown to the admin to pass on in person or by text,
 * and emailed as well when SMTP is configured.
 */
export async function createResetLink(actor: Actor | null, userId: string) {
	const a = requireAny(actor, 'admin.users');
	const [u] = await db.select().from(schema.user).where(eq(schema.user.id, userId));
	if (!u) error(404, 'User not found.');
	const token = randomBytes(32).toString('base64url');
	const expiresAt = new Date(Date.now() + RESET_HOURS * 3600 * 1000);
	await db.transaction(async (tx) => {
		await tx.insert(schema.passwordResetToken).values({ tokenHash: tokenHash(token), userId, createdBy: a.userId, expiresAt });
		await audit(tx, a, { action: 'password_reset_link', entity: 'user', entityId: userId, meta: { expiresAt } });
	});
	const url = `${config.baseUrl.replace(/\/$/, '')}/reset-password/${token}`;
	let emailed = false;
	if (await isMailConfigured()) {
		emailed = await sendMail({
			to: u.email,
			subject: 'Set your MannaScript password',
			text: `Hello ${u.name},\n\nUse this link to set your MannaScript password. It works once and expires in ${RESET_HOURS} hours.\n\n${url}\n`
		});
	}
	return { url, expiresAt, emailed };
}

export async function findResetToken(token: string) {
	const [row] = await db
		.select({ id: schema.passwordResetToken.id, userId: schema.passwordResetToken.userId, name: schema.user.name, email: schema.user.email })
		.from(schema.passwordResetToken)
		.innerJoin(schema.user, eq(schema.user.id, schema.passwordResetToken.userId))
		.where(
			and(
				eq(schema.passwordResetToken.tokenHash, tokenHash(token)),
				isNull(schema.passwordResetToken.usedAt),
				gt(schema.passwordResetToken.expiresAt, new Date())
			)
		);
	return row ?? null;
}

export async function resetPassword(token: string, password: string, ip: string | null) {
	if (password.length < 10) error(400, 'Use at least 10 characters.');
	const row = await findResetToken(token);
	if (!row) error(400, 'This link has expired or was already used. Ask your administrator for a new one.');
	const hashed = await hashPassword(password);
	await db.transaction(async (tx) => {
		const [acct] = await tx
			.select({ id: schema.account.id })
			.from(schema.account)
			.where(and(eq(schema.account.userId, row.userId), eq(schema.account.providerId, 'credential')));
		if (acct) {
			await tx.update(schema.account).set({ password: hashed, updatedAt: new Date() }).where(eq(schema.account.id, acct.id));
		} else {
			await tx.insert(schema.account).values({ id: randomUUID(), accountId: row.userId, providerId: 'credential', userId: row.userId, password: hashed });
		}
		await tx.update(schema.passwordResetToken).set({ usedAt: new Date() }).where(eq(schema.passwordResetToken.id, row.id));
		await tx.delete(schema.session).where(eq(schema.session.userId, row.userId));
		await audit(tx, { userId: row.userId, name: row.name, ip }, { action: 'password_reset', entity: 'user', entityId: row.userId });
	});
	return { email: row.email };
}

export async function setLargeType(actor: Actor | null, largeType: boolean) {
	const a = requireAny(actor);
	await db.transaction(async (tx) => {
		const [before] = await tx.select({ largeType: schema.user.largeType }).from(schema.user).where(eq(schema.user.id, a.userId));
		await tx.update(schema.user).set({ largeType, updatedAt: new Date() }).where(eq(schema.user.id, a.userId));
		await audit(tx, a, { action: 'update', entity: 'user', entityId: a.userId, before, after: { largeType } });
	});
	return { largeType };
}

export const THEMES = ['system', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

/** Saves the signed-in user's color theme (their own preference; no permission needed). */
export async function setTheme(actor: Actor | null, theme: string) {
	const a = requireAny(actor);
	if (!(THEMES as readonly string[]).includes(theme)) error(400, 'Pick Match this device, Light or Dark.');
	await db.transaction(async (tx) => {
		const [before] = await tx.select({ theme: schema.user.theme }).from(schema.user).where(eq(schema.user.id, a.userId));
		await tx.update(schema.user).set({ theme, updatedAt: new Date() }).where(eq(schema.user.id, a.userId));
		await audit(tx, a, { action: 'update', entity: 'user', entityId: a.userId, before, after: { theme } });
	});
	return { theme: theme as Theme };
}

/** First start: create the administrator named in ADMIN_EMAIL / ADMIN_PASSWORD if there are no users yet. */
export async function bootstrapAdmin() {
	if (!config.adminEmail || !config.adminPassword) return false;
	const [{ n }] = await db.execute<{ n: number }>(sql`select count(*)::int as n from "user"`).then((r) => r.rows);
	if (n > 0) return false;
	await db.transaction(async (tx) => {
		const u = await insertUser(tx, { name: config.adminName, email: config.adminEmail, password: config.adminPassword, roleKeys: ['administrator'] }, null);
		await audit(tx, null, { action: 'create', entity: 'user', entityId: u.id, after: { id: u.id, email: u.email, roles: u.roles }, meta: { bootstrap: true } });
	});
	return true;
}

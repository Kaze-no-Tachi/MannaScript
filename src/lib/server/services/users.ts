import { error } from '@sveltejs/kit';
import { and, eq, inArray, isNotNull, isNull, gt, sql } from 'drizzle-orm';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db, schema, type Q } from '../db';
import { audit } from '../audit';
import { requireAny, type Actor } from '../actor';
import { hashPassword } from '../password';
import { config } from '../config';
import { sendEmail } from '../email/send';
import { later, sendSecurityNotice } from '../email/notices';
import { googleEnabled } from '../google';
import { revokeAllForUser } from '../mcp/tokens';

const RESET_HOURS = 48;

/** Users for Settings › Users: everyone not deleted, or (showDeleted) only the deleted ones, read-only. */
export async function listUsers(actor: Actor | null, opts: { deleted?: boolean } = {}) {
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
			createdAt: schema.user.createdAt,
			deletedAt: schema.user.deletedAt,
			deletedEmail: schema.user.deletedEmail
		})
		.from(schema.user)
		.where(opts.deleted ? isNotNull(schema.user.deletedAt) : isNull(schema.user.deletedAt))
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
	let invited = false;
	if (!data.password) {
		const r = await createResetLink(a, result.id, { invite: true });
		resetLink = r.url;
		invited = r.emailed;
	}
	return { user: result, resetLink, invited };
}

export const userUpdateSchema = z.object({
	name: z.string().trim().min(1).max(120).optional(),
	email: z.string().trim().email().max(200).optional(),
	roleKeys: z.array(z.string()).optional(),
	personId: z.string().uuid().nullable().optional(),
	twoFactorRequired: z.boolean().optional(),
	/** Staff without a person record: the Go live checklist does not ask to link them. */
	staffWithoutPerson: z.boolean().optional()
});

async function snapshotUser(q: Q, id: string) {
	const [u] = await q.select().from(schema.user).where(eq(schema.user.id, id));
	if (!u) return null;
	const roles = await q
		.select({ key: schema.role.key })
		.from(schema.userRole)
		.innerJoin(schema.role, eq(schema.role.id, schema.userRole.roleId))
		.where(eq(schema.userRole.userId, id));
	return { id: u.id, name: u.name, email: u.email, active: u.active, personId: u.personId, staffWithoutPerson: u.staffWithoutPerson, twoFactorEnabled: u.twoFactorEnabled, twoFactorRequired: u.twoFactorRequired, roles: roles.map((r) => r.key).sort() };
}

export async function updateUser(actor: Actor | null, id: string, input: z.infer<typeof userUpdateSchema>) {
	const a = requireAny(actor, 'admin.users');
	const data = userUpdateSchema.parse(input);
	const before0 = await snapshotUser(db, id);
	const out = await db.transaction(async (tx) => {
		const before = await snapshotUser(tx, id);
		if (!before) error(404, 'User not found.');
		await liveUser(tx, id);
		const email = data.email?.toLowerCase();
		if (email !== undefined && email !== before.email) {
			const [taken] = await tx.select({ id: schema.user.id }).from(schema.user).where(sql`lower(${schema.user.email}) = ${email} and ${schema.user.id} <> ${id}`);
			if (taken) error(409, 'A user with that email already exists.');
		}
		await tx
			.update(schema.user)
			.set({
				...(data.name !== undefined ? { name: data.name } : {}),
				...(email !== undefined ? { email } : {}),
				...(data.personId !== undefined ? { personId: data.personId } : {}),
				...(data.twoFactorRequired !== undefined ? { twoFactorRequired: data.twoFactorRequired } : {}),
				...(data.staffWithoutPerson !== undefined ? { staffWithoutPerson: data.staffWithoutPerson } : {}),
				updatedAt: new Date()
			})
			.where(eq(schema.user.id, id));
		if (data.roleKeys) {
			const roles = await roleIds(tx, data.roleKeys);
			await tx.delete(schema.userRole).where(eq(schema.userRole.userId, id));
			if (roles.length) await tx.insert(schema.userRole).values(roles.map((r) => ({ userId: id, roleId: r.id, grantedBy: a.userId })));
		}
		// Never leave the church without someone who can manage users.
		await requireAnAdministrator(tx);
		const after = await snapshotUser(tx, id);
		await audit(tx, a, { action: 'update', entity: 'user', entityId: id, before, after });
		return after;
	});
	if (out && before0 && out.roles.join() !== before0.roles.join() && out.active) later(sendAccessChanged(a, id), 'access changed email');
	return out;
}

/** "Your access changed": the user's roles now, in plain words. */
async function sendAccessChanged(by: Actor, userId: string) {
	const [u] = await db.select({ name: schema.user.name, email: schema.user.email }).from(schema.user).where(and(eq(schema.user.id, userId), isNull(schema.user.deletedAt)));
	if (!u) return;
	const roles = await db
		.select({ name: schema.role.name })
		.from(schema.userRole)
		.innerJoin(schema.role, eq(schema.role.id, schema.userRole.roleId))
		.where(eq(schema.userRole.userId, userId))
		.orderBy(schema.role.name);
	await sendEmail({ key: 'access_changed', to: u.email, recipient: `user:${userId}`, causedBy: { userId: by.userId, name: by.name }, params: { name: u.name, by: by.name, roles: roles.map((r) => r.name) } });
}

function tokenHash(token: string) {
	return createHash('sha256').update(token).digest('hex');
}

/**
 * Admin-generated password reset link. Shown to the admin to pass on in person or by text,
 * and emailed as well when SMTP is configured: as the invite for someone who has never signed in
 * (or when invite is set), otherwise as the password link.
 */
export async function createResetLink(actor: Actor | null, userId: string, opts: { invite?: boolean } = {}) {
	const a = requireAny(actor, 'admin.users');
	const [u] = await db.select().from(schema.user).where(and(eq(schema.user.id, userId), isNull(schema.user.deletedAt)));
	if (!u) error(404, 'User not found.');
	const token = randomBytes(32).toString('base64url');
	const expiresAt = new Date(Date.now() + RESET_HOURS * 3600 * 1000);
	await db.transaction(async (tx) => {
		await tx.insert(schema.passwordResetToken).values({ tokenHash: tokenHash(token), userId, createdBy: a.userId, expiresAt });
		await audit(tx, a, { action: 'password_reset_link', entity: 'user', entityId: userId, meta: { expiresAt } });
	});
	const url = `${config.baseUrl.replace(/\/$/, '')}/reset-password/${token}`;
	const invite = opts.invite || (await neverSignedIn(userId));
	const causedBy = { userId: a.userId, name: a.name };
	const sent = invite
		? await sendEmail({ key: 'invite', to: u.email, recipient: `user:${userId}`, causedBy, params: { name: u.name, inviter: a.name, roles: await roleNamesOf(userId), url, expiresHours: RESET_HOURS, google: googleEnabled() } })
		: await sendEmail({ key: 'password_link', to: u.email, recipient: `user:${userId}`, causedBy, params: { name: u.name, url, expiresHours: RESET_HOURS } });
	return { url, expiresAt, emailed: sent.ok, invite };
}

async function roleNamesOf(userId: string) {
	const rows = await db
		.select({ name: schema.role.name })
		.from(schema.userRole)
		.innerJoin(schema.role, eq(schema.role.id, schema.userRole.roleId))
		.where(eq(schema.userRole.userId, userId))
		.orderBy(schema.role.name);
	return rows.map((r) => r.name);
}

async function neverSignedIn(userId: string) {
	const r = await db.execute<{ n: number }>(sql`select count(*)::int as n from audit_log where action = 'sign_in' and user_id = ${userId}`);
	return r.rows[0].n === 0;
}

export type InviteState = 'pending' | 'used' | 'expired' | 'none';

/**
 * Invites for the Users page: for each user who has never signed in, whether their newest password link
 * is waiting (pending), used, or expired unused. Users who have signed in, or never had a link: none.
 */
export async function inviteStatuses(actor: Actor | null, userIds?: string[]) {
	requireAny(actor, 'admin.users');
	const rows = await db.execute<{ user_id: string; created_at: Date; expires_at: Date; used_at: Date | null; signed_in: boolean }>(sql`
		select distinct on (t.user_id) t.user_id, t.created_at, t.expires_at, t.used_at,
			exists (select 1 from audit_log l where l.action = 'sign_in' and l.user_id = t.user_id) as signed_in
		from password_reset_token t
		${userIds ? sql`where t.user_id in (${sql.join((userIds.length ? userIds : ['']).map((i) => sql`${i}`), sql`, `)})` : sql``}
		order by t.user_id, t.created_at desc`);
	const out = new Map<string, { state: InviteState; createdAt: Date; expiresAt: Date }>();
	const now = Date.now();
	for (const r of rows.rows) {
		const state: InviteState = r.signed_in ? 'none' : r.used_at ? 'used' : new Date(r.expires_at).getTime() <= now ? 'expired' : 'pending';
		out.set(r.user_id, { state, createdAt: new Date(r.created_at), expiresAt: new Date(r.expires_at) });
	}
	return out;
}

/** "Send a new invite": a fresh link, emailed as the invite. */
export async function sendNewInvite(actor: Actor | null, userId: string) {
	return createResetLink(actor, userId, { invite: true });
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
	const hadPassword = await db.transaction(async (tx) => {
		const [acct] = await tx
			.select({ id: schema.account.id, password: schema.account.password })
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
		return Boolean(acct?.password);
	});
	// Setting a first password (from the invite) is not a change worth a notice.
	if (hadPassword) later(sendSecurityNotice(row.userId, 'password_changed', { ip }), 'password notice');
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

// ---------------------------------------------------------------------------
// Disable, enable and delete
// ---------------------------------------------------------------------------

/** Audit rows that only record signing in, two-factor setup or their own settings: these alone don't count as having worked on anything. */
const SIGN_IN_ACTIONS = ['sign_in', 'sign_in_failed', 'sign_out', 'two_factor_enabled', 'two_factor_disabled', 'password_reset'];

/** The administrator check: never leave the church without an active user who can manage users. */
export async function requireAnAdministrator(q: Q) {
	const [{ n }] = await q.execute<{ n: number }>(sql`
		select count(distinct u.id)::int as n from "user" u
		join user_role ur on ur.user_id = u.id join role r on r.id = ur.role_id
		where u.active and u.deleted_at is null and 'admin.users' = any(r.permissions)`).then((r) => r.rows);
	if (n === 0) error(409, 'At least one active user must keep the Administrator role.');
}

async function liveUser(q: Q, id: string) {
	const [u] = await q.select().from(schema.user).where(and(eq(schema.user.id, id), isNull(schema.user.deletedAt)));
	if (!u) error(404, 'User not found.');
	return u;
}

/** Disable or enable: a disabled account can't sign in and its sessions end at once. It can be turned back on. */
export async function setUserActive(actor: Actor | null, id: string, active: boolean) {
	const a = requireAny(actor, 'admin.users');
	if (id === a.userId) error(409, active ? 'You are already enabled.' : 'You cannot disable your own account.');
	return db.transaction(async (tx) => {
		const before = await snapshotUser(tx, id);
		await liveUser(tx, id);
		await tx.update(schema.user).set({ active, updatedAt: new Date() }).where(eq(schema.user.id, id));
		await requireAnAdministrator(tx);
		let sessionsEnded = 0;
		let appsEnded = 0;
		if (!active) {
			sessionsEnded = (await tx.delete(schema.session).where(eq(schema.session.userId, id)).returning({ id: schema.session.id })).length;
			appsEnded = await revokeAllForUser(tx, id);
		}
		const after = await snapshotUser(tx, id);
		await audit(tx, a, { action: active ? 'enable' : 'disable', entity: 'user', entityId: id, before, after, meta: active ? null : { sessionsEnded, appsEnded } });
		return after;
	});
}

/**
 * What deleting a user would do. "remove": they never did anything (only their own sessions, sign-ins and
 * settings), so the row goes. "keep_name": they did, so the account is wiped but their name stays on
 * those records. Follow-ups are assigned to people (visitation workers), not users, so deleting a user
 * leaves them with their person record, who can still be sent a visit link.
 */
export async function deletionCheck(actor: Actor | null, id: string) {
	requireAny(actor, 'admin.users');
	const u = await liveUser(db, id);
	const work = await db.execute<{ n: number }>(sql`
		select count(*)::int as n from (
			select distinct entity, entity_id from audit_log
			where user_id = ${id} and action not in (${sql.join(SIGN_IN_ACTIONS.map((x) => sql`${x}`), sql`, `)})
				and entity not in ('session', 'passkey', 'account', 'two_factor') and not (entity = 'user' and entity_id = ${id})
		) x`);
	// Columns that name a user without an audit row of their own (assignments, group leaders, counters).
	const refs = await db.execute<{ n: number }>(sql`
		select (
			(select count(*) from visit where created_by = ${id} or workers @> ${JSON.stringify([{ userId: id }])}::jsonb) +
			(select count(*) from group_member where user_id = ${id}) +
			(select count(*) from group_attendance where recorded_by = ${id}) +
			(select count(*) from giving_batch where opened_by = ${id} or closed_by = ${id} or second_counter_user_id = ${id}) +
			(select count(*) from deposit where created_by = ${id} or deposited_by = ${id}) +
			(select count(*) from statement_run where created_by = ${id}) +
			(select count(*) from pastoral_note where author_user_id = ${id}) +
			(select count(*) from saved_list where owner_user_id = ${id}) +
			(select count(*) from import_run where user_id = ${id}) +
			(select count(*) from person_tag where added_by = ${id}) +
			(select count(*) from household_tag where added_by = ${id}) +
			(select count(*) from user_role where granted_by = ${id}) +
			(select count(*) from password_reset_token where created_by = ${id})
		)::int as n`);
	const records = work.rows[0].n;
	return {
		id: u.id,
		name: u.name,
		kind: records === 0 && refs.rows[0].n === 0 ? ('remove' as const) : ('keep_name' as const),
		records,
		self: actor?.userId === id
	};
}

/**
 * Deletes a user. Never-used accounts are removed with everything that belongs only to them. Anyone who
 * worked on records is soft deleted: everything that could sign in is wiped, roles removed, the person
 * link cleared and the email freed (kept in deleted_email for the record), and the name stays.
 */
export async function deleteUser(actor: Actor | null, id: string) {
	const a = requireAny(actor, 'admin.users');
	if (id === a.userId) error(409, 'You cannot delete your own account.');
	const check = await deletionCheck(a, id);
	return db.transaction(async (tx) => {
		const before = await snapshotUser(tx, id);
		const u = await liveUser(tx, id);
		const counts = {
			sessions: (await tx.select({ n: sql<number>`count(*)::int` }).from(schema.session).where(eq(schema.session.userId, id)))[0].n,
			passkeys: (await tx.select({ n: sql<number>`count(*)::int` }).from(schema.passkey).where(eq(schema.passkey.userId, id)))[0].n,
			google: (await tx.select({ n: sql<number>`count(*)::int` }).from(schema.account).where(and(eq(schema.account.userId, id), eq(schema.account.providerId, 'google'))))[0].n > 0,
			password: (await tx.select({ n: sql<number>`count(*)::int` }).from(schema.account).where(and(eq(schema.account.userId, id), eq(schema.account.providerId, 'credential'))))[0].n > 0,
			twoFactor: (await tx.select({ n: sql<number>`count(*)::int` }).from(schema.twoFactor).where(eq(schema.twoFactor.userId, id)))[0].n > 0,
			resetTokens: (await tx.select({ n: sql<number>`count(*)::int` }).from(schema.passwordResetToken).where(eq(schema.passwordResetToken.userId, id)))[0].n,
			roles: before?.roles ?? [],
			personId: u.personId
		};
		if (check.kind === 'remove') {
			// Sessions, sign-in methods, two-factor, passkeys, reset tokens and roles go with the row (on delete cascade).
			await tx.delete(schema.user).where(eq(schema.user.id, id));
		} else {
			await revokeAllForUser(tx, id);
			await tx.delete(schema.session).where(eq(schema.session.userId, id));
			await tx.delete(schema.account).where(eq(schema.account.userId, id));
			await tx.delete(schema.twoFactor).where(eq(schema.twoFactor.userId, id));
			await tx.delete(schema.passkey).where(eq(schema.passkey.userId, id));
			await tx.delete(schema.passwordResetToken).where(eq(schema.passwordResetToken.userId, id));
			await tx.delete(schema.userRole).where(eq(schema.userRole.userId, id));
			await tx
				.update(schema.user)
				.set({ deletedAt: new Date(), active: false, deletedEmail: u.email, email: `deleted-${id}@deleted.invalid`, personId: null, twoFactorEnabled: false, googleAllowed: false, image: null, updatedAt: new Date() })
				.where(eq(schema.user.id, id));
		}
		await requireAnAdministrator(tx);
		await audit(tx, a, { action: 'delete', entity: 'user', entityId: id, before, after: check.kind === 'remove' ? null : { name: u.name, deleted: true }, meta: { kind: check.kind, records: check.records, wiped: counts } });
		return { ok: true, kind: check.kind };
	});
}

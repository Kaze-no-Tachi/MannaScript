/**
 * Settings › Users: the list's extra columns and everything about one user on their own page
 * (/settings/users/[id]). Also the security actions an administrator, or the user themselves, can take:
 * reset two-factor, sign out one session or everywhere, remove one passkey. Each is audited.
 *
 * Everything here needs admin.users, except that a user may read and act on their own sign-in
 * methods, sessions and connected apps (My account links to their own page).
 */
import { error } from '@sveltejs/kit';
import { and, desc, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import { db, schema } from './db';
import { audit, listAudit } from './audit';
import { can, requireAny, type Actor } from './actor';
import { config } from './config';
import { listUsers } from './services/users';
import { getTwoFactorPolicy } from './services/securityPolicy';
import { listPasskeys, removePasskeys } from './passkeys';
import { googleEnabled } from './google';
import { later, sendSecurityNotice } from './email/notices';
import { hasGivingPermission } from '#lib/permissions';
import { twoFactorRequiredFor, twoFactorState } from '#lib/twoFactorPolicy';
import { describeUserAgent } from '#lib/userAgent';
import { accessSummary, lastActiveText } from '#lib/userAccess';

const FAILED_DAYS = 30;

/** Rows from db.execute: timestamps may come back as strings. */
const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);

/** The signed-in user acting on their own record, or an administrator acting on anyone's. */
function selfOrAdmin(actor: Actor | null | undefined, userId: string) {
	const a = requireAny(actor);
	if (a.userId !== userId) requireAny(a, 'admin.users');
	return a;
}

async function liveUser(id: string) {
	const [u] = await db.select().from(schema.user).where(and(eq(schema.user.id, id), isNull(schema.user.deletedAt)));
	if (!u) error(404, 'User not found.');
	return u;
}

// ---------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------

/**
 * Settings › Users: listUsers plus what the list shows beside each name: last active, sign-in methods,
 * the two-factor chip, and whether an invite link is waiting.
 */
export async function listUsersForPage(actor: Actor | null, opts: { deleted?: boolean } = {}) {
	const a = requireAny(actor, 'admin.users');
	const users = await listUsers(a, opts);
	const policy = await getTwoFactorPolicy();
	const now = new Date();
	const [seen, signIns, pw, invites, perms, placeholders] = await Promise.all([
		db.execute<{ user_id: string; at: string }>(sql`select user_id, max(last_seen_at) as at from session group by user_id`),
		db.execute<{ user_id: string; at: string }>(sql`select user_id, max(at) as at from audit_log where action = 'sign_in' and entity = 'session' and user_id is not null group by user_id`),
		db.execute<{ user_id: string }>(sql`select distinct user_id from account where provider_id = 'credential' and password is not null`),
		// The newest link of each user: an invite is waiting while it is unused and current, expired once it ran out.
		db.execute<{ user_id: string; expires_at: string; used_at: string | null }>(sql`select distinct on (user_id) user_id, expires_at, used_at from password_reset_token order by user_id, created_at desc`),
		db.execute<{ user_id: string; perms: string[] }>(sql`select ur.user_id, array_agg(distinct p) as perms from user_role ur join role r on r.id = ur.role_id, unnest(r.permissions) p group by ur.user_id`),
		// Users whose person is only an account placeholder (see services/placeholders.ts).
		db.execute<{ id: string }>(sql`select u.id from "user" u join person p on p.id = u.person_id where p.account_placeholder and p.deleted_at is null`)
	]);
	const placeholderOf = new Set(placeholders.rows.map((r) => r.id));
	const seenAt = new Map(seen.rows.map((r) => [r.user_id, new Date(r.at)]));
	const signInAt = new Map(signIns.rows.map((r) => [r.user_id, new Date(r.at)]));
	const hasPw = new Set(pw.rows.map((r) => r.user_id));
	const inviteOf = new Map(
		invites.rows.filter((r) => !r.used_at).map((r) => [r.user_id, new Date(r.expires_at).getTime() <= now.getTime() ? ('expired' as const) : ('pending' as const)])
	);
	const permsOf = new Map(perms.rows.map((r) => [r.user_id, r.perms]));
	const rows = users.map((u) => {
		// Signing out deletes the session, so the last sign-in also counts as activity.
		const times = [seenAt.get(u.id), signInAt.get(u.id)].filter((x): x is Date => Boolean(x));
		const last = times.length ? new Date(Math.max(...times.map((t) => t.getTime()))) : null;
		const seesGiving = hasGivingPermission(permsOf.get(u.id) ?? []);
		const invite = last ? null : (inviteOf.get(u.id) ?? null);
		return {
			...u,
			placeholder: placeholderOf.has(u.id),
			invite,
			password: hasPw.has(u.id),
			seesGiving,
			lastActiveAt: last?.toISOString() ?? null,
			lastActive: lastActiveText(last, now, { invite: invite ?? false }),
			twoFactor: twoFactorState({ policy, accountFlag: u.twoFactorRequired, seesGiving, enabled: Boolean(u.twoFactorEnabled) })
		};
	});
	return {
		users: rows,
		policy,
		counts: {
			active: rows.filter((u) => u.active).length,
			disabled: rows.filter((u) => !u.active).length,
			neverSignedIn: rows.filter((u) => !u.lastActiveAt).length
		}
	};
}

// ---------------------------------------------------------------------------
// One user
// ---------------------------------------------------------------------------

export type InviteStatus = 'pending' | 'expired' | 'used' | 'none';

/**
 * Everything on /settings/users/[id]. `full` is false when a user without admin.users opens their own
 * page: then only Account (read-only), Sign-in and security, Sessions and Connected apps are filled in.
 */
export async function getUserDetail(actor: Actor | null, id: string) {
	const a = selfOrAdmin(actor, id);
	const self = a.userId === id;
	const full = can(a, 'admin.users');
	const u = await liveUser(id);
	const now = new Date();

	const roles = await db
		.select({ key: schema.role.key, name: schema.role.name, permissions: schema.role.permissions })
		.from(schema.userRole)
		.innerJoin(schema.role, eq(schema.role.id, schema.userRole.roleId))
		.where(eq(schema.userRole.userId, id))
		.orderBy(schema.role.name);
	const perms = [...new Set(roles.flatMap((r) => r.permissions))];
	const seesGiving = hasGivingPermission(perms);
	const policy = await getTwoFactorPolicy();

	const person = u.personId
		? (await db.execute<{ id: string; name: string; placeholder: boolean }>(sql`select id, coalesce(preferred_name, first_name) || ' ' || last_name as name, account_placeholder as placeholder from person where id = ${u.personId}`)).rows[0] ?? null
		: null;
	const [created] = (
		await db.execute<{ at: string; user_name: string | null }>(sql`select at, user_name from audit_log where action = 'create' and entity = 'user' and entity_id = ${id} order by id limit 1`)
	).rows;

	// Sign-in methods.
	const accounts = await db.select({ providerId: schema.account.providerId, password: schema.account.password, updatedAt: schema.account.updatedAt }).from(schema.account).where(eq(schema.account.userId, id));
	const credential = accounts.find((x) => x.providerId === 'credential' && x.password);
	const google = accounts.some((x) => x.providerId === 'google');
	const passkeys = await listPasskeys(a, id);
	const [tf] = await db.select({ lockedUntil: schema.twoFactor.lockedUntil }).from(schema.twoFactor).where(eq(schema.twoFactor.userId, id));

	// The last sign-in, from the audit log; the device from the session it opened, when that is still there.
	const [last] = (
		await db.execute<{ at: string; ip: string | null; method: string | null }>(sql`
			select at, ip, meta->>'method' as method from audit_log
			where action = 'sign_in' and entity = 'session' and user_id = ${id} order by id desc limit 1`)
	).rows;
	let lastDevice: string | null = null;
	if (last) {
		const [s] = (
			await db.execute<{ user_agent: string | null }>(sql`
				select user_agent from session where user_id = ${id}
				order by abs(extract(epoch from created_at - ${iso(last.at)}::timestamptz)) limit 1`)
		).rows;
		if (s?.user_agent) lastDevice = describeUserAgent(s.user_agent);
	}

	// Failed sign-ins in the last 30 days: by this account's email, or recorded against this account.
	const email = u.email.toLowerCase();
	const failedWhere = sql`action = 'sign_in_failed' and at > now() - make_interval(days => ${FAILED_DAYS}) and (meta->>'email' = ${email} or (entity = 'session' and entity_id = ${id}))`;
	const [{ n: failedCount }] = (await db.execute<{ n: number }>(sql`select count(*)::int as n from audit_log where ${failedWhere}`)).rows;
	const failedRecent = (await db.execute<{ at: string; ip: string | null; reason: string | null }>(sql`select at, ip, meta->>'reason' as reason from audit_log where ${failedWhere} order by id desc limit 5`)).rows;

	// Lockout: the sign-in page refuses this email while the window holds perEmail failures (see signInBlocked).
	const { windowMinutes, perEmail } = config.signInLimits;
	const inWindow = (await db.execute<{ at: string }>(sql`select at from audit_log where action = 'sign_in_failed' and at > now() - make_interval(mins => ${windowMinutes}) and meta->>'email' = ${email} order by at desc limit ${perEmail}`)).rows;
	let lockedUntil: string | null = null;
	if (inWindow.length >= perEmail) lockedUntil = new Date(new Date(inWindow[perEmail - 1].at).getTime() + windowMinutes * 60_000).toISOString();
	const codeLockedUntil = tf?.lockedUntil && tf.lockedUntil > now ? tf.lockedUntil.toISOString() : null;

	const sessions = (
		await db
			.select({ id: schema.session.id, ip: schema.session.ipAddress, userAgent: schema.session.userAgent, createdAt: schema.session.createdAt, lastSeenAt: schema.session.lastSeenAt, method: schema.session.method })
			.from(schema.session)
			.where(and(eq(schema.session.userId, id), gt(schema.session.expiresAt, now)))
			.orderBy(desc(schema.session.lastSeenAt))
	).map((s) => ({ id: s.id, ip: s.ip, device: describeUserAgent(s.userAgent), method: s.method, createdAt: s.createdAt.toISOString(), lastSeenAt: s.lastSeenAt.toISOString(), current: s.id === a.sessionId }));

	// The invite: shown only until they have signed in once.
	const signedIn = Boolean(last) || sessions.length > 0;
	let invite: { status: InviteStatus; createdAt: string | null; createdBy: string | null; expiresAt: string | null; usedAt: string | null } | null = null;
	if (!signedIn && full) {
		const [t] = (
			await db.execute<{ created_at: string; expires_at: string; used_at: string | null; by: string | null }>(sql`
				select t.created_at, t.expires_at, t.used_at, b.name as by from password_reset_token t left join "user" b on b.id = t.created_by
				where t.user_id = ${id} order by t.created_at desc limit 1`)
		).rows;
		invite = t
			? { status: t.used_at ? 'used' : new Date(t.expires_at) < now ? 'expired' : 'pending', createdAt: iso(t.created_at), createdBy: t.by, expiresAt: iso(t.expires_at), usedAt: iso(t.used_at) }
			: { status: 'none', createdAt: null, createdBy: null, expiresAt: null, usedAt: null };
	}

	const lastActiveAt = [sessions[0]?.lastSeenAt, iso(last?.at)].filter((x): x is string => Boolean(x)).sort().at(-1) ?? null;
	const activity = full && can(a, 'audit.view') ? await listAudit(a, { userId: id, limit: 20 }) : null;

	return {
		self,
		full,
		account: {
			id: u.id,
			name: u.name,
			email: u.email,
			active: u.active,
			person,
			staffWithoutPerson: u.staffWithoutPerson,
			createdAt: (created ? new Date(created.at) : u.createdAt).toISOString(),
			createdBy: created?.user_name ?? null,
			updatedAt: u.updatedAt.toISOString(),
			lastActiveAt,
			lastActive: lastActiveText(lastActiveAt, now, { invite: invite?.status === 'pending' || invite?.status === 'expired' ? invite.status : false })
		},
		roles: full ? roles.map((r) => ({ key: r.key, name: r.name })) : [],
		access: full ? accessSummary(perms) : [],
		signIn: {
			password: credential ? { changedAt: credential.updatedAt.toISOString() } : null,
			googleEnabled: googleEnabled(),
			google: google ? { email: u.email } : null,
			passkeys: passkeys.map((p) => ({ id: p.id, name: p.name, createdAt: p.createdAt.toISOString(), lastUsedAt: p.lastUsedAt?.toISOString() ?? null })),
			twoFactor: {
				enabled: Boolean(u.twoFactorEnabled),
				accountFlag: u.twoFactorRequired,
				required: twoFactorRequiredFor(policy, u.twoFactorRequired, seesGiving),
				policy
			},
			last: last ? { at: iso(last.at)!, method: last.method, ip: last.ip, device: lastDevice } : null,
			failed: { count: failedCount, days: FAILED_DAYS, recent: failedRecent.map((f) => ({ at: iso(f.at)!, ip: f.ip, reason: f.reason })) },
			lockedUntil,
			codeLockedUntil
		},
		sessions,
		invite,
		activity
	};
}

// ---------------------------------------------------------------------------
// Security actions
// ---------------------------------------------------------------------------

/**
 * Turns two-factor off for a user (a lost phone): their authenticator secret and backup codes are
 * removed. If two-factor is required for them, they set it up again the next time they sign in.
 */
export async function resetTwoFactor(actor: Actor | null, userId: string) {
	const a = requireAny(actor, 'admin.users');
	const u = await liveUser(userId);
	const result = await db.transaction(async (tx) => {
		const removed = (await tx.delete(schema.twoFactor).where(eq(schema.twoFactor.userId, userId)).returning({ id: schema.twoFactor.id })).length;
		await tx.update(schema.user).set({ twoFactorEnabled: false, updatedAt: new Date() }).where(eq(schema.user.id, userId));
		await audit(tx, a, {
			action: 'two_factor_disabled',
			entity: 'user',
			entityId: userId,
			before: { twoFactorEnabled: Boolean(u.twoFactorEnabled) },
			after: { twoFactorEnabled: false },
			meta: { reset: true, byAdmin: a.userId !== userId, removed }
		});
		return { reset: true };
	});
	// Sent after the change, never with anything that undoes it.
	later(sendSecurityNotice(userId, 'two_factor_reset', { by: { userId: a.userId, name: a.name } }), 'two-factor reset notice');
	return result;
}

/** Ends one session of a user (theirs, or anyone's for an administrator). */
export async function signOutSession(actor: Actor | null, userId: string, sessionId: string) {
	const a = selfOrAdmin(actor, userId);
	await liveUser(userId);
	const result = await db.transaction(async (tx) => {
		const [s] = await tx
			.delete(schema.session)
			.where(and(eq(schema.session.id, sessionId), eq(schema.session.userId, userId)))
			.returning({ ip: schema.session.ipAddress, userAgent: schema.session.userAgent });
		if (!s) error(404, 'That session has already ended.');
		await audit(tx, a, { action: 'sign_out', entity: 'session', entityId: userId, meta: { ended: 1, device: describeUserAgent(s.userAgent), sessionIp: s.ip, byAdmin: a.userId !== userId } });
		return { ended: 1 };
	});
	return result;
}

/**
 * Ends every session of a user. Signing yourself out everywhere keeps the session you are using, so the
 * page doesn't sign you out under your hand: that is "sign out other sessions".
 */
export async function signOutEverywhere(actor: Actor | null, userId: string) {
	const a = selfOrAdmin(actor, userId);
	await liveUser(userId);
	const keep = a.userId === userId ? a.sessionId : null;
	const result = await db.transaction(async (tx) => {
		const ended = (
			await tx
				.delete(schema.session)
				.where(keep ? and(eq(schema.session.userId, userId), ne(schema.session.id, keep)) : eq(schema.session.userId, userId))
				.returning({ id: schema.session.id })
		).length;
		await audit(tx, a, { action: 'sign_out', entity: 'session', entityId: userId, meta: { everywhere: true, ended, keptCurrent: Boolean(keep), byAdmin: a.userId !== userId } });
		return { ended };
	});
	return result;
}

/** Removes one passkey of a user (theirs, or anyone's for an administrator). Audited in removePasskeys. */
export async function removeUserPasskey(actor: Actor | null, userId: string, passkeyId: string) {
	const a = selfOrAdmin(actor, userId);
	await liveUser(userId);
	const result = await removePasskeys(a, { id: passkeyId, userId });
	return result;
}

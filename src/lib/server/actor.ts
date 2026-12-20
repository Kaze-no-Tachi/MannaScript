/**
 * The actor is the signed-in user as the server sees them: their permissions, from every role they hold.
 * Every service function takes an actor and checks it. Pages and API routes share those services,
 * so a rule is enforced in one place no matter how the data is reached.
 */
import { error } from '@sveltejs/kit';
import { eq, and, inArray, sql } from 'drizzle-orm';
import { db, schema } from './db';
import { getTwoFactorPolicy, twoFactorRequiredFor } from './services/securityPolicy';
import {
	type Permission,
	hasGivingPermission,
	defaultIdleMinutes
} from '#lib/permissions';

export interface Actor {
	userId: string;
	name: string;
	email: string;
	perms: Set<Permission>;
	roleKeys: string[];
	roleNames: string[];
	idleMinutes: number;
	twoFactorEnabled: boolean;
	/** Two-factor is required (by the church-wide policy or for this account) and not set up yet: only the setup page is allowed. */
	needsTwoFactorSetup: boolean;
	/** Two-factor is required for this account, by its own flag or the church-wide policy. */
	twoFactorRequired: boolean;
	sessionId: string | null;
	largeType: boolean;
	theme: 'system' | 'light' | 'dark';
	personId: string | null;
	ip: string | null;
}

/** Used by the seed script and other trusted server-side jobs. Never attached to a request. */
export function systemActor(perms: Permission[] = []): Actor {
	return {
		userId: 'system',
		name: 'System',
		email: '',
		perms: new Set(perms),
		roleKeys: [],
		roleNames: [],
		idleMinutes: 60,
		twoFactorEnabled: true,
		needsTwoFactorSetup: false,
		twoFactorRequired: false,
		sessionId: null,
		largeType: false,
		theme: 'system',
		personId: null,
		ip: null
	};
}

export async function loadActor(
	userId: string,
	opts: { sessionId?: string | null; ip?: string | null; method?: string } = {}
): Promise<Actor | null> {
	const [u] = await db.select().from(schema.user).where(eq(schema.user.id, userId));
	if (!u || !u.active) return null;
	const roles = await db
		.select({ key: schema.role.key, name: schema.role.name, permissions: schema.role.permissions, idle: schema.role.idleTimeoutMinutes })
		.from(schema.userRole)
		.innerJoin(schema.role, eq(schema.role.id, schema.userRole.roleId))
		.where(eq(schema.userRole.userId, userId));
	const perms = new Set<Permission>();
	for (const r of roles) for (const p of r.permissions) perms.add(p as Permission);
	const giving = hasGivingPermission(perms);
	const idle = roles.length
		? Math.min(...roles.map((r) => r.idle), giving ? defaultIdleMinutes(perms) : Infinity)
		: defaultIdleMinutes(perms);
	const twoFactorEnabled = Boolean(u.twoFactorEnabled);
	const required = twoFactorRequiredFor(await getTwoFactorPolicy(), u.twoFactorRequired, giving);
	return {
		userId: u.id,
		name: u.name,
		email: u.email,
		perms,
		roleKeys: roles.map((r) => r.key),
		roleNames: roles.map((r) => r.name),
		idleMinutes: idle,
		twoFactorEnabled,
		// A passkey sign-in verified the user (fingerprint, face or PIN): that is the second factor.
		needsTwoFactorSetup: required && !twoFactorEnabled && opts.method !== 'passkey',
		twoFactorRequired: required,
		sessionId: opts.sessionId ?? null,
		largeType: u.largeType,
		theme: (['light', 'dark'].includes(u.theme) ? u.theme : 'system') as 'system' | 'light' | 'dark',
		personId: u.personId,
		ip: opts.ip ?? null
	};
}

export function can(actor: Actor | null | undefined, perm: Permission): boolean {
	return Boolean(actor && !actor.needsTwoFactorSetup && actor.perms.has(perm));
}

export function canAny(actor: Actor | null | undefined, ...perms: Permission[]): boolean {
	return perms.some((p) => can(actor, p));
}

/** Throws 401 when signed out, 403 when the actor holds none of the permissions. */
export function requireAny(actor: Actor | null | undefined, ...perms: Permission[]): Actor {
	if (!actor) error(401, 'Sign in first.');
	if (actor.needsTwoFactorSetup) error(403, 'Set up two-factor sign-in first.');
	if (perms.length && !perms.some((p) => actor.perms.has(p))) {
		error(403, 'Your role does not allow this.');
	}
	return actor;
}

export function requireSignedIn(actor: Actor | null | undefined): Actor {
	return requireAny(actor);
}

/** How much of the people list this actor may see. */
export type PeopleScope = 'all' | 'class' | 'names' | 'none';

export function peopleScope(actor: Actor | null | undefined): PeopleScope {
	if (can(actor, 'people.view')) return 'all';
	if (can(actor, 'people.class')) return 'class';
	if (can(actor, 'people.names')) return 'names';
	return 'none';
}

/**
 * Groups the actor leads (or assists): as their user account, or as the person their account is linked to.
 * A substitute teacher counts from their first Sunday to their last.
 */
export async function ledGroupIds(actor: Actor): Promise<string[]> {
	const rows = await db.execute<{ id: string }>(sql`
		select distinct gm.group_id as id from group_member gm join "group" g on g.id = gm.group_id
		where g.deleted_at is null and gm.role in ('leader', 'assistant')
			and (gm.left_on is null or (gm.substitute and gm.left_on >= current_date))
			and (not gm.substitute or gm.joined_on is null or gm.joined_on <= current_date)
			and (gm.user_id = ${actor.userId} ${actor.personId ? sql`or gm.person_id = ${actor.personId}` : sql``})`);
	return rows.rows.map((r) => r.id);
}

/** Person ids a teacher (a group leader) may see: the current members of the groups they lead. */
export async function classPersonIds(actor: Actor): Promise<string[]> {
	const groups = await ledGroupIds(actor);
	if (!groups.length) return [];
	const rows = await db.execute<{ id: string }>(sql`
		select distinct person_id as id from group_member where group_id in (${sql.join(groups.map((g) => sql`${g}`), sql`, `)}) and person_id is not null and left_on is null`);
	return rows.rows.map((r) => r.id);
}

/** Throws 404 unless the actor may see this person. */
export async function requirePersonVisible(actor: Actor | null | undefined, personId: string) {
	const a = requireAny(actor, 'people.view', 'people.class');
	if (can(a, 'people.view')) return a;
	const ids = await classPersonIds(a);
	if (!ids.includes(personId)) error(404, 'Not found.');
	return a;
}

export async function userHasRole(userId: string, roleKey: string) {
	const rows = await db
		.select({ k: schema.role.key })
		.from(schema.userRole)
		.innerJoin(schema.role, eq(schema.role.id, schema.userRole.roleId))
		.where(and(eq(schema.userRole.userId, userId), eq(schema.role.key, roleKey)));
	return rows.length > 0;
}

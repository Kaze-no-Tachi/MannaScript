/**
 * To-do counts for the menu badges. Each count shows only to people who can act on it, and uses the
 * same function as the dashboard card or list it stands for, so the numbers always agree. Counts are
 * cached per user for 60 seconds; any change the user saves clears their cache (hooks.server.ts).
 */
import { sql } from 'drizzle-orm';
import { db } from '../db';
import { can, canAny, type Actor } from '../actor';
import { followUpSummary } from './visits';
import { undepositedGiftCount } from './deposits';
import { needsBaptism } from './reports';
import { getTwoFactorPolicy, twoFactorRequiredFor } from './securityPolicy';
import { config } from '../config';
import { hasGivingPermission } from '$lib/permissions';

export type NavCounts = Partial<Record<'visitors' | 'followUp' | 'spiritual' | 'offerings' | 'gifts' | 'users' | 'backups', number | '!'>>;

const cache = new Map<string, { at: number; counts: NavCounts }>();
const TTL = 60_000;

export function clearNavCounts(userId: string) {
	cache.delete(userId);
}

/** Open offerings more than two days old: the counter's own, or every one for the Treasurer. */
export async function staleOfferings(a: Actor) {
	const own = !canAny(a, 'giving.entry', 'giving.view');
	const [r] = (await db.execute<{ n: number }>(sql`
		select count(*)::int as n from giving_batch where status = 'open' and batch_date < current_date - 2
		${own ? sql`and opened_by = ${a.userId}` : sql``}`)).rows;
	return r.n;
}

/** Active users who must use two-factor under the church policy (or their own flag) and have not set it up. */
export async function usersNeedingTwoFactor() {
	const policy = await getTwoFactorPolicy();
	const rows = await db.execute<{ required: boolean; enabled: boolean | null; perms: string[] | null }>(sql`
		select u.two_factor_required as required, u.two_factor_enabled as enabled,
			(select array_agg(distinct p) from user_role ur join role r on r.id = ur.role_id, unnest(r.permissions) p where ur.user_id = u.id) as perms
		from "user" u where u.active`);
	return rows.rows.filter((u) => !u.enabled && twoFactorRequiredFor(policy, u.required, hasGivingPermission(u.perms ?? []))).length;
}

/** The off-site copy is failing or more than two days old (only when an off-site target is set). */
export async function offsiteBackupProblem() {
	if (!config.s3.configured) return false;
	const [last] = (await db.execute<{ at: string; ok: boolean }>(sql`
		select at, coalesce((meta->>'uploaded')::boolean, false) as ok from audit_log where action = 'backup' order by id desc limit 1`)).rows;
	const [good] = (await db.execute<{ at: string }>(sql`
		select at from audit_log where action = 'backup' and (meta->>'uploaded')::boolean order by id desc limit 1`)).rows;
	if (!last || !last.ok || !good) return true;
	return Date.now() - new Date(good.at).getTime() > 48 * 3600_000;
}

export async function navCounts(a: Actor): Promise<NavCounts> {
	const hit = cache.get(a.userId);
	if (hit && Date.now() - hit.at < TTL) return hit.counts;
	const counts: NavCounts = {};
	if (can(a, 'people.view')) {
		const f = await followUpSummary(a);
		counts.visitors = f.stale;
		if (f.mine) counts.followUp = f.mine.overdue;
	}
	if (can(a, 'spiritual.view')) counts.spiritual = (await needsBaptism(a)).length;
	if (canAny(a, 'giving.batch', 'giving.entry')) counts.offerings = await staleOfferings(a);
	if (canAny(a, 'giving.batch', 'giving.entry')) counts.gifts = await undepositedGiftCount();
	if (can(a, 'admin.users')) counts.users = await usersNeedingTwoFactor();
	if (can(a, 'admin.settings') && (await offsiteBackupProblem())) counts.backups = '!';
	cache.set(a.userId, { at: Date.now(), counts });
	return counts;
}

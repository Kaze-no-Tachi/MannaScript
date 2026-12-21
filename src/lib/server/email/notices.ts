/**
 * Account emails sent after something happens: security notices, access changed, sign-in problems, and
 * the invite and password link. Security notices go after the change and never carry a code or a link
 * that undoes it.
 */
import { and, eq, isNull, sql } from 'drizzle-orm';
import { db, schema } from '../db';
import { config } from '../config';
import { sendEmail, type SendResult } from './send';
import { when } from './define';

export { deviceOf, ipRange } from './device';

export type SecurityKind = 'password_changed' | 'two_factor_off' | 'two_factor_reset' | 'passkey_added' | 'app_connected' | 'new_device';

const KEY: Record<SecurityKind, string> = {
	password_changed: 'security_password_changed',
	two_factor_off: 'security_two_factor_off',
	two_factor_reset: 'security_two_factor_off',
	passkey_added: 'security_passkey_added',
	app_connected: 'security_app_connected',
	new_device: 'security_new_device'
};

async function liveUser(userId: string) {
	const [u] = await db.select({ id: schema.user.id, name: schema.user.name, email: schema.user.email }).from(schema.user).where(and(eq(schema.user.id, userId), isNull(schema.user.deletedAt)));
	return u ?? null;
}

/**
 * Tells a user something changed on their account. meta: the device and IP it came from (new device),
 * a passkey or app name (detail), and who caused it, for the sent-mail log.
 */
export async function sendSecurityNotice(
	userId: string,
	kind: SecurityKind,
	meta: { device?: string | null; ip?: string | null; detail?: string | null; at?: Date; by?: { userId: string | null; name: string } | null } = {}
): Promise<SendResult | null> {
	const u = await liveUser(userId);
	if (!u) return null;
	const detail = kind === 'two_factor_off' ? 'turned off' : kind === 'two_factor_reset' ? 'reset by an administrator' : (meta.detail ?? null);
	return sendEmail({
		key: KEY[kind],
		to: u.email,
		recipient: `user:${u.id}`,
		causedBy: meta.by ?? { userId: u.id, name: u.name },
		params: { name: u.name, when: when(meta.at ?? new Date(), config.timeZone), device: meta.device ?? null, ip: meta.ip ?? null, detail }
	});
}

/** Never awaited by a request: a slow database or mail server must not slow a sign-in. */
export function later(p: Promise<unknown>, what: string) {
	p.catch((e) => console.error(`[email] ${what}:`, (e as Error).message));
}

// ---------------------------------------------------------------------------
// New-device sign-ins
// ---------------------------------------------------------------------------

/**
 * Called before a successful sign-in is written. A new device is a browser and network not seen in this
 * user's sign-ins of the last 90 days. The first sign-in that records devices never counts as new.
 */
export async function isNewDevice(userId: string, device: string, range: string) {
	const r = await db.execute<{ any_known: boolean; seen: boolean }>(sql`
		select exists (select 1 from audit_log where action = 'sign_in' and user_id = ${userId} and meta ? 'device') as any_known,
			exists (select 1 from audit_log where action = 'sign_in' and user_id = ${userId} and at > now() - interval '90 days'
				and meta->>'device' = ${device} and coalesce(meta->>'ipRange', '') = ${range}) as seen`);
	const row = r.rows[0];
	return Boolean(row?.any_known) && !row?.seen;
}

// ---------------------------------------------------------------------------
// Sign-in problems
// ---------------------------------------------------------------------------

export const SIGN_IN_PROBLEM_COUNT = 10;

/**
 * Called after a failed sign-in is written. On the tenth failure in an hour for one account (and not
 * again until the count drops), email every administrator.
 */
export async function checkSignInProblems(email: string) {
	const e = email.trim().toLowerCase();
	if (!e) return;
	const [u] = await db.select({ id: schema.user.id, name: schema.user.name, email: schema.user.email }).from(schema.user).where(sql`lower(${schema.user.email}) = ${e} and ${schema.user.deletedAt} is null`);
	if (!u) return;
	const [r] = (await db.execute<{ n: number; first: Date }>(sql`select count(*)::int as n, min(at) as first from audit_log where action = 'sign_in_failed' and at > now() - interval '1 hour' and meta->>'email' = ${e}`)).rows;
	if (r.n !== SIGN_IN_PROBLEM_COUNT) return;
	const { settingsAdmins } = await import('../services/backup');
	for (const a of await settingsAdmins()) {
		await sendEmail({
			key: 'sign_in_problems',
			to: a.email,
			recipient: `user:${a.id}`,
			params: { name: a.name, account: u.email, accountName: u.name, failures: r.n, since: when(new Date(r.first), config.timeZone) }
		});
	}
}

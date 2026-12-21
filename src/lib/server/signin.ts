import { sql } from 'drizzle-orm';
import type { RequestEvent } from '@sveltejs/kit';
import { db, schema } from './db';
import { audit } from './audit';
import { config } from './config';
import { hashPassword, verifyPassword } from './password';
import { checkSignInProblems, deviceOf, ipRange, isNewDevice, later, sendSecurityNotice } from './email/notices';

/** The real client IP (see clientIp.ts), worked out once per request in hooks.server.ts. */
export function clientIp(event: RequestEvent) {
	return event.locals.ip ?? null;
}

/** Only same-site relative paths are allowed as a post-sign-in destination. */
export function safeNext(next: string | null | undefined) {
	return next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
}

export async function findUserByEmail(email: string) {
	const [u] = await db
		.select()
		.from(schema.user)
		.where(sql`lower(${schema.user.email}) = ${email.trim().toLowerCase()}`);
	return u ?? null;
}

/**
 * Writes a sign-in or failed sign-in to the audit log, with the device ("Chrome on Windows") and network.
 * A completed sign-in from a new device emails the user; the tenth failure in an hour for one account
 * emails the administrators (src/lib/server/email/notices.ts). Neither slows the sign-in.
 */
export async function logSignIn(
	event: RequestEvent,
	ok: boolean,
	user: { id: string; name: string } | null,
	meta: Record<string, unknown>
) {
	const ip = clientIp(event);
	const device = deviceOf(event.request.headers.get('user-agent'));
	const range = ipRange(ip);
	// A Google sign-in still waiting for its code is finished (and checked) by the two-factor page.
	const complete = ok && user && meta.twoFactor !== 'pending';
	const fresh = complete ? await isNewDevice(user.id, device, range).catch(() => false) : false;
	await audit(db, user ? { userId: user.id, name: user.name, ip } : { userId: '', name: '', ip }, {
		action: ok ? 'sign_in' : 'sign_in_failed',
		entity: 'session',
		entityId: user?.id ?? null,
		meta: { ...meta, device, ipRange: range }
	});
	if (fresh && user) later(sendSecurityNotice(user.id, 'new_device', { device, ip }), 'new device notice');
	if (!ok && typeof meta.email === 'string') later(checkSignInProblems(meta.email), 'sign-in problems');
}

/**
 * Sign-in throttling. Failed attempts are already written to the audit log, so the counts come
 * from there: they survive restarts and need no extra table. Both the account's email and the
 * caller's IP address are limited within a sliding window.
 */
export async function signInBlocked(event: RequestEvent, email: string | null): Promise<boolean> {
	const { windowMinutes, perEmail, perIp } = config.signInLimits;
	const ip = clientIp(event);
	const since = sql`now() - make_interval(mins => ${windowMinutes})`;
	if (email) {
		const [r] = await db
			.select({ n: sql<number>`count(*)::int` })
			.from(schema.auditLog)
			.where(sql`${schema.auditLog.action} = 'sign_in_failed' and ${schema.auditLog.at} > ${since} and ${schema.auditLog.meta}->>'email' = ${email.trim().toLowerCase()}`);
		if (r.n >= perEmail) return true;
	}
	if (ip) {
		const [r] = await db
			.select({ n: sql<number>`count(*)::int` })
			.from(schema.auditLog)
			.where(sql`${schema.auditLog.action} = 'sign_in_failed' and ${schema.auditLog.at} > ${since} and ${schema.auditLog.ip} = ${ip}`);
		if (r.n >= perIp) return true;
	}
	return false;
}

let dummyHash: Promise<string> | null = null;

/**
 * Spends the same Argon2 work as a real password check, so an unknown or disabled email
 * answers no faster than a known one.
 */
export async function equalTimePasswordCheck(password: string) {
	dummyHash ??= hashPassword('not-a-real-password-' + Math.random());
	await verifyPassword(await dummyHash, password);
}

/**
 * Sign in with Google: an OpenID Connect authorization-code flow with PKCE, kept in MannaScript so the
 * church's rules stay in one place.
 *
 * - On only when GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set.
 * - No sign-up: Google's verified email must match an existing, active user. Anyone else is refused
 *   ("This Google account isn't set up for MannaScript...") with an audit row holding the email only.
 * - The first Google sign-in connects Google to the account. After the user or an administrator
 *   disconnects it, Google sign-in stays off for that account until the user connects again from
 *   Settings > My account.
 * - The church's two-factor policy still applies: a user who must use two-factor enters their
 *   authenticator code after Google (the session waits, with nothing open, until they do).
 *
 * GOOGLE_AUTH_URL, GOOGLE_TOKEN_URL and GOOGLE_USERINFO_URL exist for tests (a mock Google); leave them unset.
 */
import { error, redirect, type RequestEvent } from '@sveltejs/kit';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { and, eq, lt, sql } from 'drizzle-orm';
import { db, schema } from './db';
import { audit } from './audit';
import { config } from './config';
import { logSignIn, safeNext } from './signin';
import { startSession } from './sessions';
import { getTwoFactorPolicy, twoFactorRequiredFor } from './services/securityPolicy';
import { hasGivingPermission, type Permission } from '$lib/permissions';
import type { Actor } from './actor';

const env = (k: string) => (process.env[k] ?? '').trim();

export function googleConfig() {
	const clientId = env('GOOGLE_CLIENT_ID');
	const clientSecret = env('GOOGLE_CLIENT_SECRET');
	if (!clientId || !clientSecret) return null;
	return {
		clientId,
		clientSecret,
		authUrl: env('GOOGLE_AUTH_URL') || 'https://accounts.google.com/o/oauth2/v2/auth',
		tokenUrl: env('GOOGLE_TOKEN_URL') || 'https://oauth2.googleapis.com/token',
		userinfoUrl: env('GOOGLE_USERINFO_URL') || 'https://openidconnect.googleapis.com/v1/userinfo',
		redirectUri: `${config.baseUrl.replace(/\/$/, '')}/auth/google/callback`
	};
}

export const googleEnabled = () => googleConfig() !== null;

export const UNKNOWN_GOOGLE = "This Google account isn't set up for MannaScript. Ask your church office.";
const STATE_COOKIE = 'ms_google_state';
const b64url = (b: Buffer) => b.toString('base64url');

interface Pending {
	state: string;
	verifier: string;
	mode: 'signin' | 'connect';
	userId: string | null;
	next: string;
}

/** Sends the browser to Google. mode connect needs a signed-in user. */
export async function startGoogle(event: RequestEvent, mode: 'signin' | 'connect', actor: Actor | null): Promise<Response> {
	const g = googleConfig();
	if (!g) error(404, 'Google sign-in is not set up.');
	if (mode === 'connect' && !actor) redirect(303, '/sign-in');
	const id = randomUUID();
	const p: Pending = { state: b64url(randomBytes(24)), verifier: b64url(randomBytes(32)), mode, userId: actor?.userId ?? null, next: safeNext(event.url.searchParams.get('next')) };
	await db.delete(schema.verification).where(and(sql`${schema.verification.identifier} like 'google:%'`, lt(schema.verification.expiresAt, new Date())));
	await db.insert(schema.verification).values({ id, identifier: `google:${id}`, value: JSON.stringify(p), expiresAt: new Date(Date.now() + 10 * 60_000) });
	event.cookies.set(STATE_COOKIE, id, { path: '/auth/google', httpOnly: true, sameSite: 'lax', secure: config.secureCookies, maxAge: 600 });
	const q = new URLSearchParams({
		client_id: g.clientId,
		redirect_uri: g.redirectUri,
		response_type: 'code',
		scope: 'openid email profile',
		state: p.state,
		code_challenge: b64url(createHash('sha256').update(p.verifier).digest()),
		code_challenge_method: 'S256',
		prompt: 'select_account'
	});
	// An outside address: SvelteKit's redirect() is for this site only.
	return new Response(null, { status: 303, headers: { location: `${g.authUrl}?${q}`, 'cache-control': 'no-store' } });
}

async function exchange(code: string, verifier: string) {
	const g = googleConfig()!;
	const t = await fetch(g.tokenUrl, {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
		body: new URLSearchParams({ code, client_id: g.clientId, client_secret: g.clientSecret, redirect_uri: g.redirectUri, grant_type: 'authorization_code', code_verifier: verifier })
	});
	if (!t.ok) return null;
	const tok = (await t.json()) as { access_token?: string };
	if (!tok.access_token) return null;
	const u = await fetch(g.userinfoUrl, { headers: { authorization: `Bearer ${tok.access_token}`, accept: 'application/json' } });
	if (!u.ok) return null;
	const info = (await u.json()) as { sub?: string; email?: string; email_verified?: boolean | string };
	if (!info.sub || !info.email) return null;
	return { sub: String(info.sub), email: String(info.email).toLowerCase(), verified: info.email_verified === true || info.email_verified === 'true' };
}

async function seesGiving(userId: string) {
	const rows = await db.execute<{ permissions: string[] }>(sql`select r.permissions from user_role ur join role r on r.id = ur.role_id where ur.user_id = ${userId}`);
	return hasGivingPermission(new Set(rows.rows.flatMap((r) => r.permissions) as Permission[]));
}

/** Google came back. Returns where to send the browser. */
export async function finishGoogle(event: RequestEvent, actor: Actor | null): Promise<string> {
	const id = event.cookies.get(STATE_COOKIE);
	event.cookies.delete(STATE_COOKIE, { path: '/auth/google' });
	const [row] = id ? await db.select().from(schema.verification).where(eq(schema.verification.identifier, `google:${id}`)) : [];
	if (row) await db.delete(schema.verification).where(eq(schema.verification.id, row.id));
	const p = row && row.expiresAt > new Date() ? (JSON.parse(row.value) as Pending) : null;
	const back = p?.mode === 'connect' ? '/settings/account' : '/sign-in';
	if (!p || event.url.searchParams.get('state') !== p.state) return `${back}?google=expired`;
	const code = event.url.searchParams.get('code');
	if (!code) return `${back}?google=cancelled`;
	const info = await exchange(code, p.verifier);
	if (!info) return `${back}?google=failed`;

	if (p.mode === 'connect') {
		if (!actor || actor.userId !== p.userId) return '/sign-in';
		const [u] = await db.select().from(schema.user).where(eq(schema.user.id, actor.userId));
		if (!info.verified || info.email !== u.email.toLowerCase()) return '/settings/account?google=mismatch';
		await db.transaction(async (tx) => {
			await tx.delete(schema.account).where(and(eq(schema.account.userId, u.id), eq(schema.account.providerId, 'google')));
			await tx.insert(schema.account).values({ id: randomUUID(), userId: u.id, providerId: 'google', accountId: info.sub });
			await tx.update(schema.user).set({ googleAllowed: true }).where(eq(schema.user.id, u.id));
			await audit(tx, actor, { action: 'update', entity: 'user', entityId: u.id, after: { google: 'connected' }, meta: { google: 'connect' } });
		});
		return '/settings/account?google=connected';
	}

	const [u] = info.verified ? await db.select().from(schema.user).where(sql`lower(${schema.user.email}) = ${info.email}`) : [];
	const [linked] = u ? await db.select().from(schema.account).where(and(eq(schema.account.userId, u.id), eq(schema.account.providerId, 'google'))) : [];
	const refused = !u || !u.active || !u.googleAllowed || (linked && linked.accountId !== info.sub);
	if (refused) {
		await logSignIn(event, false, null, { email: info.email, method: 'google', reason: 'google_not_set_up' });
		return '/sign-in?google=unknown';
	}
	if (!linked) await db.insert(schema.account).values({ id: randomUUID(), userId: u.id, providerId: 'google', accountId: info.sub });
	const required = twoFactorRequiredFor(await getTwoFactorPolicy(), u.twoFactorRequired, await seesGiving(u.id));
	const pending = required && Boolean(u.twoFactorEnabled);
	await startSession(event, u.id, 'google', { secondFactorPending: pending });
	if (pending) {
		await logSignIn(event, true, { id: u.id, name: u.name }, { email: info.email, method: 'google', twoFactor: 'pending' });
		return `/two-factor?next=${encodeURIComponent(p.next)}`;
	}
	await logSignIn(event, true, { id: u.id, name: u.name }, { email: info.email, method: 'google', twoFactor: false });
	return p.next;
}

/** Disconnect Google from an account: the user themself, or an administrator (admin.users). */
export async function disconnectGoogle(actor: Actor, userId: string) {
	const { requireAny } = await import('./actor');
	if (actor.userId !== userId) requireAny(actor, 'admin.users');
	const [linked] = await db.select().from(schema.account).where(and(eq(schema.account.userId, userId), eq(schema.account.providerId, 'google')));
	if (!linked) error(404, 'Google is not connected to this account.');
	await requireAnotherWay(userId, 'google');
	await db.transaction(async (tx) => {
		await tx.delete(schema.account).where(and(eq(schema.account.userId, userId), eq(schema.account.providerId, 'google')));
		await tx.update(schema.user).set({ googleAllowed: false }).where(eq(schema.user.id, userId));
		await audit(tx, actor, { action: 'update', entity: 'user', entityId: userId, before: { google: 'connected' }, after: { google: 'disconnected' }, meta: { google: 'disconnect', byAdmin: actor.userId !== userId } });
	});
	return { ok: true };
}

/** Ways a user can sign in: password, Google (when on), passkeys. Refuses to take away the last one. */
export async function signInWays(userId: string) {
	const accounts = await db.select().from(schema.account).where(eq(schema.account.userId, userId));
	const [{ n }] = (await db.execute<{ n: number }>(sql`select count(*)::int as n from passkey where user_id = ${userId}`)).rows;
	return { password: accounts.some((a) => a.providerId === 'credential' && a.password), google: googleEnabled() && accounts.some((a) => a.providerId === 'google'), passkeys: n };
}

export async function requireAnotherWay(userId: string, removing: 'google' | 'passkey', passkeysLeft?: number) {
	const w = await signInWays(userId);
	const left = (w.password ? 1 : 0) + (removing === 'google' ? 0 : w.google ? 1 : 0) + (removing === 'passkey' ? (passkeysLeft ?? 0) : w.passkeys);
	if (left < 1) error(409, 'That is the last way this person can sign in. Set a password or add another sign-in method first.');
}

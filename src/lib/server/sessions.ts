/**
 * Starting a session for a user who proved who they are some other way than a password: Google or a
 * passkey. The session is an ordinary Better Auth session (same table, same signed cookie), so idle
 * timeouts, role checks and sign-out work unchanged. The method is kept on the session row.
 */
import { createHmac } from 'node:crypto';
import type { RequestEvent } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { getAuth } from './auth';
import { db, schema } from './db';
import { config } from './config';

export type SignInMethod = 'password' | 'google' | 'passkey';

export async function startSession(event: RequestEvent, userId: string, method: SignInMethod, opts: { secondFactorPending?: boolean } = {}) {
	const ctx = await getAuth().$context;
	const s = await ctx.internalAdapter.createSession(userId, true);
	if (!s) throw new Error('could not start a session');
	await db
		.update(schema.session)
		.set({ method, secondFactorPending: Boolean(opts.secondFactorPending), ipAddress: event.locals.ip, userAgent: event.request.headers.get('user-agent') })
		.where(eq(schema.session.id, s.id));
	const cookie = ctx.authCookies.sessionToken;
	const signed = `${s.token}.${createHmac('sha256', config.authSecret).update(s.token).digest('base64')}`;
	const { maxAge: _ignored, ...options } = cookie.attributes as Record<string, unknown>;
	void _ignored;
	event.cookies.set(cookie.name, signed, { path: '/', httpOnly: true, sameSite: 'lax', secure: config.secureCookies, ...(options as object) });
	return s;
}

import { fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import { eq } from 'drizzle-orm';
import { getAuth } from '#lib/server/auth';
import { db, schema } from '#lib/server/db';
import { logSignIn, safeNext, signInBlocked } from '#lib/server/signin';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (locals.actor) redirect(303, '/');
	return { next: url.searchParams.get('next') ?? '', viaGoogle: Boolean(locals.pendingSecondFactor) };
};

export const actions: Actions = {
	default: async (event) => {
		const form = await event.request.formData();
		const code = String(form.get('code') ?? '').replace(/\s+/g, '');
		const backup = form.get('mode') === 'backup';
		const next = safeNext(String(form.get('next') ?? ''));
		if (!code) return fail(400, { message: 'Enter the code.', restart: false });
		// Better Auth also allows only 5 tries per challenge and locks the second factor after repeated failures.
		if (await signInBlocked(event, null)) {
			await logSignIn(event, false, null, { reason: 'rate_limited' });
			return fail(429, { message: 'Too many sign-in attempts. Wait 15 minutes and try again.', restart: false });
		}
		let user: { id: string; name: string } | null = null;
		try {
			const auth = getAuth();
			const r = backup
				? await auth.api.verifyBackupCode({ body: { code, trustDevice: false }, headers: event.request.headers })
				: await auth.api.verifyTOTP({ body: { code, trustDevice: false }, headers: event.request.headers });
			user = (r as { user?: { id: string; name: string } }).user ?? null;
		} catch (e) {
			if (e instanceof APIError) {
				await logSignIn(event, false, null, { reason: 'bad_two_factor_code', backup });
				const expired = /cookie|challenge|attempts/i.test(e.message);
				return fail(400, {
					message: expired ? 'That sign-in attempt has expired. Start again.' : 'That code is not right. Try the newest code in your app.',
					restart: expired
				});
			}
			throw e;
		}
		const pending = event.locals.pendingSecondFactor;
		if (pending) {
			// Signed in with Google: the code completes the sign-in on the same session.
			await db.update(schema.session).set({ secondFactorPending: false }).where(eq(schema.session.id, pending.sessionId));
			await logSignIn(event, true, { id: pending.userId, name: pending.name }, { method: 'google', twoFactor: true, backup });
		} else if (user) await logSignIn(event, true, user, { method: 'password', twoFactor: true, backup });
		redirect(303, next);
	}
};

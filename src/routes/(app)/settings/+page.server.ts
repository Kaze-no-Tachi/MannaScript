import { fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import { getAuth } from '$lib/server/auth';
import { audit } from '$lib/server/audit';
import { db } from '$lib/server/db';
import type { Actions } from './$types';

export const actions: Actions = {
	/** Turns two-factor off for the signed-in user, unless an administrator requires it for this account. */
	disableTwoFactor: async (event) => {
		const a = event.locals.actor;
		if (!a) redirect(303, '/sign-in');
		if (a.twoFactorRequired) return fail(403, { message: 'Your administrator requires two-factor sign-in for this account.' });
		const password = String((await event.request.formData()).get('password') ?? '');
		try {
			await getAuth().api.disableTwoFactor({ body: { password }, headers: event.request.headers });
		} catch (e) {
			if (e instanceof APIError) return fail(400, { message: 'That password is not right.' });
			throw e;
		}
		await audit(db, a, { action: 'two_factor_disabled', entity: 'user', entityId: a.userId });
		redirect(303, '/settings?2fa=off');
	}
};

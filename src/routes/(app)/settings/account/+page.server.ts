import { fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import { getAuth } from '#lib/server/auth';
import { audit } from '#lib/server/audit';
import { db } from '#lib/server/db';
import { setTheme, THEMES } from '#lib/server/services/users';
import { googleEnabled, signInWays } from '#lib/server/google';
import { listPasskeys } from '#lib/server/passkeys';
import { later, sendSecurityNotice } from '#lib/server/email/notices';
import { myDigests } from '#lib/server/email/prefs';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const a = locals.actor;
	if (!a) redirect(303, '/sign-in');
	return { google: googleEnabled(), ways: await signInWays(a.userId), passkeys: await listPasskeys(a), digests: await myDigests(a) };
};

export const actions: Actions = {
	/** Saves the color theme. Works as a plain form post (no JavaScript) from the sidebar switch and this page. */
	theme: async (event) => {
		const a = event.locals.actor;
		if (!a) redirect(303, '/sign-in');
		const fd = await event.request.formData();
		const theme = String(fd.get('theme') ?? '');
		if (!(THEMES as readonly string[]).includes(theme)) return fail(400, { message: 'Pick Match this device, Light or Dark.' });
		await setTheme(a, theme);
		const back = String(fd.get('next') ?? '');
		redirect(303, back.startsWith('/') && !back.startsWith('//') ? back : '/settings/account');
	},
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
		later(sendSecurityNotice(a.userId, 'two_factor_off', { ip: a.ip }), 'two-factor notice');
		redirect(303, '/settings/account?2fa=off');
	}
};

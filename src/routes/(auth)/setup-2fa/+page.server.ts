import { fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import QRCode from 'qrcode';
import { getAuth } from '$lib/server/auth';
import { audit } from '$lib/server/audit';
import { db } from '$lib/server/db';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.actor) redirect(303, '/sign-in');
	return { required: locals.actor.needsTwoFactorSetup, enabled: locals.actor.twoFactorEnabled, name: locals.actor.name };
};

export const actions: Actions = {
	/** Step 1: confirm the password, get a secret and backup codes. */
	start: async (event) => {
		if (!event.locals.actor) redirect(303, '/sign-in');
		const password = String((await event.request.formData()).get('password') ?? '');
		try {
			const r = await getAuth().api.enableTwoFactor({ body: { password }, headers: event.request.headers });
			if (!('totpURI' in r)) return fail(400, { message: 'Could not start setup.' });
			const secret = new URL(r.totpURI).searchParams.get('secret') ?? '';
			const qr = await QRCode.toString(r.totpURI, { type: 'svg', margin: 1, width: 200, color: { dark: '#14304D', light: '#FFFFFF' } });
			return { step: 2 as const, qr, secret, backupCodes: r.backupCodes };
		} catch (e) {
			if (e instanceof APIError) return fail(400, { message: 'That password is not right.' });
			throw e;
		}
	},
	/** Step 2: prove the app works by entering a code. */
	verify: async (event) => {
		const actor = event.locals.actor;
		if (!actor) redirect(303, '/sign-in');
		const form = await event.request.formData();
		const code = String(form.get('code') ?? '').replace(/\s+/g, '');
		try {
			await getAuth().api.verifyTOTP({ body: { code }, headers: event.request.headers });
		} catch (e) {
			if (e instanceof APIError) {
				return fail(400, {
					step: 2 as const,
					qr: String(form.get('qr') ?? ''),
					secret: String(form.get('secret') ?? ''),
					backupCodes: String(form.get('backupCodes') ?? '').split(',').filter(Boolean),
					message: 'That code did not match. Check the time on your phone and try the newest code.'
				});
			}
			throw e;
		}
		await audit(db, actor, { action: 'two_factor_enabled', entity: 'user', entityId: actor.userId });
		redirect(303, '/settings/account?2fa=on');
	}
};

/**
 * /pass/in/<token>: finishes setting up a phone. Opening the link changes nothing (mail scanners open
 * links too); "Use this phone" marks the link used, sets the device cookie and goes to /pass, so the
 * token is no longer in the address bar.
 */
import { error, redirect } from '@sveltejs/kit';
import { openPassLogin, redeemPassLogin, setPassCookie } from '#lib/server/pass';
import { linkMiss } from '#lib/server/linkLimit';
import type { Actions, PageServerLoad } from './$types';

const GONE = "This link isn't active.";

export const load: PageServerLoad = async ({ params, locals }) => {
	const { view, known } = await openPassLogin(params.token);
	if (!known) linkMiss(locals.ip ?? null, Date.now(), 'pass');
	if (!view) error(404, GONE);
	return { view };
};

export const actions: Actions = {
	use: async ({ params, locals, request, cookies }) => {
		const r = await redeemPassLogin(params.token, { ip: locals.ip ?? null, userAgent: request.headers.get('user-agent') });
		if (!r) {
			linkMiss(locals.ip ?? null, Date.now(), 'pass');
			error(404, GONE);
		}
		setPassCookie(cookies, r.deviceToken);
		redirect(303, '/pass');
	}
};

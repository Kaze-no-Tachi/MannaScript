import { fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import { getAuth } from '$lib/server/auth';
import { equalTimePasswordCheck, findUserByEmail, logSignIn, safeNext, signInBlocked } from '$lib/server/signin';
import { getChurch } from '$lib/server/services/settings';
import { logoDataUrl } from '$lib/server/services/branding';
import { googleEnabled } from '$lib/server/google';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (locals.actor) redirect(303, locals.actor.needsTwoFactorSetup ? '/setup-2fa' : '/');
	const church = await getChurch();
	return {
		church: { name: church.name, logo: await logoDataUrl() },
		google: googleEnabled(),
		googleError: url.searchParams.get('google'),
		idle: url.searchParams.get('reason') === 'idle' || locals.idleExpired,
		reset: url.searchParams.has('reset'),
		next: url.searchParams.get('next') ?? ''
	};
};

export const actions: Actions = {
	default: async (event) => {
		const form = await event.request.formData();
		const email = String(form.get('email') ?? '').trim();
		const password = String(form.get('password') ?? '');
		const next = safeNext(String(form.get('next') ?? ''));
		const failMsg = { email, message: 'That email and password do not match.' };
		if (!email || !password) return fail(400, { email, message: 'Enter your email and password.' });

		const tooMany = { email, message: 'Too many sign-in attempts. Wait 15 minutes and try again.' };
		if (await signInBlocked(event, email)) {
			await logSignIn(event, false, null, { email: email.toLowerCase(), reason: 'rate_limited' });
			return fail(429, tooMany);
		}
		const u = await findUserByEmail(email);
		if (!u || !u.active) {
			await equalTimePasswordCheck(password);
			await logSignIn(event, false, u ? { id: u.id, name: u.name } : null, { email: email.toLowerCase(), reason: u ? 'disabled' : 'unknown_email' });
			return fail(400, failMsg);
		}
		let twoFactor = false;
		try {
			const r = await getAuth().api.signInEmail({
				body: { email: u.email, password, rememberMe: false },
				headers: event.request.headers
			});
			twoFactor = 'twoFactorRedirect' in r && Boolean(r.twoFactorRedirect);
		} catch (e) {
			if (e instanceof APIError) {
				await logSignIn(event, false, { id: u.id, name: u.name }, { email: email.toLowerCase(), reason: 'bad_password' });
				return fail(400, failMsg);
			}
			throw e;
		}
		if (twoFactor) redirect(303, `/two-factor?next=${encodeURIComponent(next)}`);
		await logSignIn(event, true, { id: u.id, name: u.name }, { email, method: 'password', twoFactor: false });
		redirect(303, next);
	}
};

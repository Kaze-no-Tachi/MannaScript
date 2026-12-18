import { error, fail, isHttpError, redirect } from '@sveltejs/kit';
import { findResetToken, resetPassword } from '$lib/server/services/users';
import { clientIp } from '$lib/server/signin';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params }) => {
	const row = await findResetToken(params.token);
	if (!row) error(400, 'This link has expired or was already used. Ask your administrator for a new one.');
	return { email: row.email };
};

export const actions: Actions = {
	default: async (event) => {
		const form = await event.request.formData();
		const password = String(form.get('password') ?? '');
		if (password !== String(form.get('confirm') ?? '')) return fail(400, { message: 'The two passwords do not match.' });
		try {
			await resetPassword(event.params.token, password, clientIp(event));
		} catch (e) {
			if (isHttpError(e)) return fail(e.status, { message: e.body.message });
			throw e;
		}
		redirect(303, '/sign-in?reset=1');
	}
};

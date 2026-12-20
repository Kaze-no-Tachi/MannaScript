import { redirect } from '@sveltejs/kit';
import { getAuth } from '#lib/server/auth';
import { audit } from '#lib/server/audit';
import { db } from '#lib/server/db';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => redirect(303, '/');

export const actions: Actions = {
	default: async (event) => {
		const actor = event.locals.actor;
		try {
			await getAuth().api.signOut({ headers: event.request.headers });
		} catch {
			/* already signed out */
		}
		if (actor) await audit(db, actor, { action: 'sign_out', entity: 'session', entityId: actor.userId });
		redirect(303, '/sign-in');
	}
};

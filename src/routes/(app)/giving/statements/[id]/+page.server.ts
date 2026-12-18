import { can, requireAny } from '$lib/server/actor';
import { isMailConfigured } from '$lib/server/mail';
import { getRun } from '$lib/server/services/statements';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const a = requireAny(locals.actor, 'giving.view');
	return { ...(await getRun(a, params.id)), canEmail: can(a, 'giving.edit'), mailConfigured: await isMailConfigured() };
};

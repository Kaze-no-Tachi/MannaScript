import { can, requireAny } from '$lib/server/actor';
import { listFunds } from '$lib/server/services/giving';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const a = requireAny(locals.actor, 'giving.view');
	return { funds: await listFunds(a), canEdit: can(a, 'giving.edit') };
};

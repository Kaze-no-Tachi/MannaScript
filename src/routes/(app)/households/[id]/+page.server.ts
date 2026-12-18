import { can } from '$lib/server/actor';
import { getHousehold } from '$lib/server/services/households';
import { unitForHousehold } from '$lib/server/services/giving';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => ({
	household: await getHousehold(locals.actor, params.id),
	canEdit: can(locals.actor, 'people.edit'),
	givingUnit: can(locals.actor, 'giving.view') ? await unitForHousehold(locals.actor, params.id) : null
});

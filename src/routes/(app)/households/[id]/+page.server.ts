import { can } from '$lib/server/actor';
import { getHousehold } from '$lib/server/services/households';
import { givingForHousehold } from '$lib/server/services/givingPanel';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => ({
	household: await getHousehold(locals.actor, params.id),
	canEdit: can(locals.actor, 'people.edit'),
	giving: can(locals.actor, 'giving.view') ? await givingForHousehold(locals.actor, params.id) : null
});

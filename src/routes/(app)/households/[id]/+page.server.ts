import { can } from '$lib/server/actor';
import { getHousehold } from '$lib/server/services/households';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => ({
	household: await getHousehold(locals.actor, params.id),
	canEdit: can(locals.actor, 'people.edit')
});

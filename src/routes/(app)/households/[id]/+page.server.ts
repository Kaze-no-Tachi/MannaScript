import { can } from '$lib/server/actor';
import { getHousehold } from '$lib/server/services/households';
import { givingForHousehold } from '$lib/server/services/givingPanel';
import { personGroups } from '$lib/server/services/groups';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const household = await getHousehold(locals.actor, params.id);
	return {
	household,
	groups: await personGroups(locals.actor, household.members.map((m: { id: string }) => m.id)),
	canEdit: can(locals.actor, 'people.edit'),
	giving: can(locals.actor, 'giving.view') ? await givingForHousehold(locals.actor, params.id) : null
};
};

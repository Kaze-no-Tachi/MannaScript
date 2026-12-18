import { can } from '$lib/server/actor';
import { getUnit, listFunds } from '$lib/server/services/giving';
import { unitStatements } from '$lib/server/services/statements';
import { unitFaithPromise } from '$lib/server/services/faithPromise';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params, url }) => {
	const year = url.searchParams.get('year') ? Number(url.searchParams.get('year')) : undefined;
	const unit = await getUnit(locals.actor, params.id, year);
	return { ...unit, funds: await listFunds(locals.actor), canEdit: can(locals.actor, 'giving.edit'), canEntry: can(locals.actor, 'giving.entry'), statements: await unitStatements(locals.actor, params.id), faithPromise: await unitFaithPromise(locals.actor, params.id, unit.year) };
};

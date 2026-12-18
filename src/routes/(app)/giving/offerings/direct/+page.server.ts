import { can, requireAny } from '$lib/server/actor';
import { giftsOutsideOfferings } from '$lib/server/services/gifts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const a = requireAny(locals.actor, 'giving.view', 'giving.entry');
	return { list: await giftsOutsideOfferings(a, { from: url.searchParams.get('from') ?? undefined, to: url.searchParams.get('to') ?? undefined }), canOpenUnits: can(a, 'giving.view') };
};

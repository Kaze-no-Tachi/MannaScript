import { can, canAny, requireAny } from '#lib/server/actor';
import { getGivingSettings, listBatches } from '#lib/server/services/batches';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const a = requireAny(locals.actor, 'giving.batch', 'giving.entry', 'giving.view');
	return {
		batches: await listBatches(a),
		settings: await getGivingSettings(a),
		canOpen: canAny(a, 'giving.batch', 'giving.entry'),
		canSettings: can(a, 'giving.edit'),
		canGift: can(a, 'giving.entry'),
		seesDirect: canAny(a, 'giving.view', 'giving.entry'),
		seesAll: canAny(a, 'giving.view', 'giving.entry')
	};
};

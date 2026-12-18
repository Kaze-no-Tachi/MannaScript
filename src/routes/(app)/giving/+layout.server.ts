import { can, canAny, requireAny } from '$lib/server/actor';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals }) => {
	const a = requireAny(locals.actor, 'giving.batch', 'giving.entry', 'giving.view');
	return { givingTabs: { units: can(a, 'giving.view'), offerings: canAny(a, 'giving.batch', 'giving.entry', 'giving.view'), funds: can(a, 'giving.view'), statements: can(a, 'giving.view'), faithPromise: can(a, 'giving.view') } };
};

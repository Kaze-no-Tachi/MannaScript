import { requireAny } from '#lib/server/actor';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals }) => {
	requireAny(locals.actor, 'giving.batch', 'giving.entry', 'giving.view');
	return {};
};

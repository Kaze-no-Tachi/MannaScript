import { requireAny } from '$lib/server/actor';
import { getChurch } from '$lib/server/services/settings';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	requireAny(locals.actor, 'admin.settings');
	return { settings: await getChurch() };
};

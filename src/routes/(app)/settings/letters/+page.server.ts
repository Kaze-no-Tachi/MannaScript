import { requireAny } from '#lib/server/actor';
import { getChurch } from '#lib/server/services/settings';
import { letterSettings, listTemplates } from '#lib/server/services/letters';
import type { PageServerLoad } from './$types';

/** Settings, Letters: the letter templates and where the address prints (letters.manage or admin.settings). */
export const load: PageServerLoad = async ({ locals }) => {
	const a = requireAny(locals.actor, 'letters.manage', 'admin.settings');
	const church = await getChurch();
	return { templates: await listTemplates(a), settings: await letterSettings(), pastorName: church.pastorName };
};

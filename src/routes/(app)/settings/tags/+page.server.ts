import { can, requireAny } from '#lib/server/actor';
import { listTags, tagSettings } from '#lib/server/services/tags';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const a = requireAny(locals.actor, 'people.view');
	return { tags: await listTags(a), settings: await tagSettings(), canManage: can(a, 'admin.settings') };
};

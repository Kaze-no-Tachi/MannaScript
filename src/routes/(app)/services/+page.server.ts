import { error } from '@sveltejs/kit';
import { requireAny } from '#lib/server/actor';
import { visibleGroup } from '#lib/nav';
import { getChurch } from '#lib/server/services/settings';
import type { PageServerLoad } from './$types';

/** The landing page for the /services menu group (planned features only, so far): a 404 when they are hidden. */
export const load: PageServerLoad = async ({ locals }) => {
	const a = requireAny(locals.actor);
	const group = visibleGroup([...a.perms], '/services', { soon: (await getChurch()).showSoon });
	if (!group) error(404, 'Not found');
	return { group };
};

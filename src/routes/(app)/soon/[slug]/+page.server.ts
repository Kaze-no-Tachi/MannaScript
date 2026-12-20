import { error, redirect } from '@sveltejs/kit';
import { requireAny } from '#lib/server/actor';
import { SHIPPED, soonItem } from '#lib/nav';
import { getChurch } from '#lib/server/services/settings';
import type { PageServerLoad } from './$types';

/**
 * A planned feature's Coming soon page. The normal 404 when the slug is unknown, the user could not see
 * the menu item, or the church hides coming soon features. A shipped feature's old address redirects.
 */
export const load: PageServerLoad = async ({ locals, params }) => {
	const a = requireAny(locals.actor);
	if (SHIPPED[params.slug]) redirect(308, SHIPPED[params.slug]);
	const item = soonItem([...a.perms], params.slug, { soon: (await getChurch()).showSoon });
	if (!item) error(404, 'Not found');
	return { item: { label: item.label, icon: item.icon, summary: item.summary ?? item.blurb } };
};

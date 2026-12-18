import { error } from '@sveltejs/kit';
import { requireAny } from '$lib/server/actor';
import { visibleGroup } from '$lib/nav';
import type { PageServerLoad } from './$types';

/** The landing page for the /church-book menu group. */
export const load: PageServerLoad = async ({ locals }) => {
	const a = requireAny(locals.actor);
	const group = visibleGroup([...a.perms], '/church-book');
	if (!group) error(403, 'You do not have access to this.');
	return { group };
};

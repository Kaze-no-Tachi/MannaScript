import { error, redirect } from '@sveltejs/kit';
import { requireAny } from '#lib/server/actor';
import { visibleGroup } from '#lib/nav';
import type { PageServerLoad } from './$types';

/** /people (the People menu label, and a short path people type) goes to Members. */
export const load: PageServerLoad = async ({ locals }) => {
	const a = requireAny(locals.actor);
	if (!visibleGroup([...a.perms], '/people')) error(403, 'You do not have access to this.');
	redirect(303, '/members');
};

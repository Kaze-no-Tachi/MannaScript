import { redirect } from '@sveltejs/kit';
import { getGroup } from '#lib/server/services/groups';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const g = await getGroup(locals.actor, params.id);
	// Sunday school classes have their own page in the Sunday school section.
	if (g.group.kind === 'class') redirect(308, `/sunday-school/classes/${g.group.id}`);
	return g;
};

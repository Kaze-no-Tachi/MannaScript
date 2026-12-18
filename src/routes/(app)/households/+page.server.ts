import { can } from '$lib/server/actor';
import { listHouseholds } from '$lib/server/services/households';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => ({
	households: await listHouseholds(locals.actor, { q: url.searchParams.get('q') ?? undefined }),
	q: url.searchParams.get('q') ?? '',
	canEdit: can(locals.actor, 'people.edit'),
	openNew: url.searchParams.has('new')
});

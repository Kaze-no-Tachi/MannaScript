import { can } from '$lib/server/actor';
import { listHouseholds } from '$lib/server/services/households';
import { listTags } from '$lib/server/services/tags';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => ({
	households: await listHouseholds(locals.actor, { q: url.searchParams.get('q') ?? undefined, tags: url.searchParams.get('tags') ?? undefined, tagMode: url.searchParams.get('tagMode') === 'any' ? 'any' : 'all' }),
	tags: (await listTags(locals.actor)).map((t) => ({ id: t.id, name: t.name })),
	q: url.searchParams.get('q') ?? '',
	canEdit: can(locals.actor, 'people.edit'),
	openNew: url.searchParams.has('new')
});

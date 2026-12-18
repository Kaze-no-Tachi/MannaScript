import { can, requireAny } from '$lib/server/actor';
import { listPeople } from '$lib/server/services/people';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const a = requireAny(locals.actor, 'people.view', 'people.class');
	const status = url.searchParams.get('status') ?? 'nonmembers';
	const q = url.searchParams.get('q') ?? '';
	const people = await listPeople(a, { status: ['nonmembers', 'visitors', 'attenders', 'prospects'].includes(status) ? status : 'nonmembers', q: q || undefined, sort: 'first_visit' });
	return { people, status, q, canEdit: can(a, 'people.edit') };
};

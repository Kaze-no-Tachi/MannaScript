import { error } from '@sveltejs/kit';
import { can, requireAny } from '$lib/server/actor';
import { getPerson } from '$lib/server/services/people';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const a = requireAny(locals.actor, 'people.edit');
	const p = await getPerson(a, params.id);
	if (p.status === 'member' || p.status === 'non_resident_member') error(409, 'This person is already on the church roll.');
	return { person: p.person, status: p.status, canBaptize: can(a, 'spiritual.edit') };
};

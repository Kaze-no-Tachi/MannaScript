import { error, redirect } from '@sveltejs/kit';
import { can, requireAny, type Actor } from './actor';

/** /visitation and /visits: the follow-up lists, or My visits for someone who only records visits. */
export function toVisitationHome(actor: Actor | null): never {
	const a = requireAny(actor);
	if (can(a, 'people.view')) redirect(303, '/visitation/follow-up');
	if (can(a, 'visitation.log')) redirect(303, '/visits/mine');
	error(403, 'You do not have access to this.');
}

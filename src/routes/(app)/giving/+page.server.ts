import { redirect } from '@sveltejs/kit';
import { can, canAny, requireAny } from '#lib/server/actor';
import { listUnits } from '#lib/server/services/giving';
import { listHouseholds } from '#lib/server/services/households';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	// Counters have no giving history: their Giving page is the offerings they are counting.
	if (!can(locals.actor, 'giving.view') && canAny(locals.actor, 'giving.batch', 'giving.entry')) redirect(303, '/giving/offerings');
	const a = requireAny(locals.actor, 'giving.view');
	const year = Number(url.searchParams.get('year') ?? new Date().getFullYear());
	return {
		year,
		q: url.searchParams.get('q') ?? '',
		units: await listUnits(a, { q: url.searchParams.get('q') ?? undefined, year }),
		canEdit: can(a, 'giving.edit'),
		canRecord: canAny(a, 'giving.batch', 'giving.entry'),
		canGift: can(a, 'giving.entry'),
		households: can(a, 'giving.edit') && can(a, 'people.view') ? (await listHouseholds(a)).map((h) => ({ id: h.id, name: h.name })) : []
	};
};

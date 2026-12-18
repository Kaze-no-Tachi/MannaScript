import { churchRoll } from '$lib/server/services/reports';
import { today } from '$lib/server/services/common';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const date = url.searchParams.get('date') || today();
	return { roll: await churchRoll(locals.actor, date) };
};

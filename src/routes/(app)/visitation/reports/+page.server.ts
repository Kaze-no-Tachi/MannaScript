import { requireAny } from '$lib/server/actor';
import { listVisitReports } from '$lib/server/services/visitLinks';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const a = requireAny(locals.actor, 'visitation.log');
	return { pending: await listVisitReports(a, 'pending'), recent: (await listVisitReports(a, 'approved')).slice(0, 10) };
};

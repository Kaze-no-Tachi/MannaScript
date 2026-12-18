import { requireAny } from '$lib/server/actor';
import { faithPromiseReport } from '$lib/server/services/faithPromise';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const a = requireAny(locals.actor, 'giving.view');
	const year = Number(url.searchParams.get('year') ?? new Date().getFullYear());
	return { report: await faithPromiseReport(a, year) };
};

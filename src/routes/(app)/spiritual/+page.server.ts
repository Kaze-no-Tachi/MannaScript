import { needsBaptism, spiritualRecordsForYear } from '$lib/server/services/reports';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const year = Number(url.searchParams.get('year') ?? new Date().getFullYear());
	return { year, needs: await needsBaptism(locals.actor), records: await spiritualRecordsForYear(locals.actor, year) };
};

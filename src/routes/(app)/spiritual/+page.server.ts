import { baptismNotRecorded, spiritualRecordsForYear } from '#lib/server/services/reports';
import { can } from '#lib/server/actor';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const year = Number(url.searchParams.get('year') ?? new Date().getFullYear());
	return { year, notRecorded: await baptismNotRecorded(locals.actor), records: await spiritualRecordsForYear(locals.actor, year), canEdit: can(locals.actor, 'spiritual.edit') };
};

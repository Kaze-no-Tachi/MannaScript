import { can } from '$lib/server/actor';
import { directory } from '$lib/server/services/reports';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => ({
	households: await directory(locals.actor, { includeVisitors: url.searchParams.get('visitors') === '1' }),
	visitors: url.searchParams.get('visitors') === '1',
	canPdf: can(locals.actor, 'people.view')
});

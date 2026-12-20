import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { listVisitReports } from '#lib/server/services/visitLinks';

export const GET = api(async ({ locals, url }) => {
	const s = url.searchParams.get('status');
	return json(await listVisitReports(locals.actor, s === 'approved' || s === 'rejected' ? s : 'pending'));
});

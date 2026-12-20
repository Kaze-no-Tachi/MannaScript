import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { rejectVisitReport } from '#lib/server/services/visitLinks';

/** Body: { reason? }. */
export const POST = api(async ({ locals, params, request }) => {
	const text = await request.text();
	return json(await rejectVisitReport(locals.actor, params.id!, text ? JSON.parse(text) : {}));
});

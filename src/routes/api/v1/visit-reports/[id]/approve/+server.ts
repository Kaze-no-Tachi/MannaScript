import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { approveVisitReport } from '$lib/server/services/visitLinks';

/** Body (optional): the leader's edits to the report before it is recorded. */
export const POST = api(async ({ locals, params, request }) => {
	const text = await request.text();
	return json(await approveVisitReport(locals.actor, params.id!, text ? JSON.parse(text) : {}));
});

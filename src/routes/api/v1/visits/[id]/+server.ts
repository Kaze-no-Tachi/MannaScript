import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { requireAny } from '$lib/server/actor';
import { deleteVisit, updateVisit } from '$lib/server/services/visits';

export const PATCH = api(async ({ locals, params, request }) => {
	requireAny(locals.actor, 'visitation.log');
	return json(await updateVisit(locals.actor, params.id!, await request.json()));
});
export const DELETE = api(async ({ locals, params }) => json(await deleteVisit(locals.actor, params.id!)));

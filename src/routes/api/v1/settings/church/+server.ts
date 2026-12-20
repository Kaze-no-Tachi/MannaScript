import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { requireSignedIn } from '#lib/server/actor';
import { getChurch, updateChurch } from '#lib/server/services/settings';

export const GET = api(async ({ locals }) => {
	requireSignedIn(locals.actor);
	return json(await getChurch());
});
export const PATCH = api(async ({ locals, request }) => json(await updateChurch(locals.actor, await request.json())));

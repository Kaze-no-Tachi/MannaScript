import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { requireAny } from '$lib/server/actor';
import { tagSettings, updateTagSettings } from '$lib/server/services/tags';

export const GET = api(async ({ locals }) => {
	requireAny(locals.actor, 'people.view');
	return json(await tagSettings());
});
export const PATCH = api(async ({ locals, request }) => json(await updateTagSettings(locals.actor, await request.json())));

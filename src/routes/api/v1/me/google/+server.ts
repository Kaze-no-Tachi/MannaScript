import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { requireSignedIn } from '$lib/server/actor';
import { disconnectGoogle } from '$lib/server/google';

export const DELETE = api(async ({ locals }) => {
	const a = requireSignedIn(locals.actor);
	return json(await disconnectGoogle(a, a.userId));
});

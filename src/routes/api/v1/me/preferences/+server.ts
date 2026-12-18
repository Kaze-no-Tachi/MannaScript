import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { api, readJson } from '$lib/server/http';
import { setLargeType } from '$lib/server/services/users';

export const PATCH = api(async (event) => {
	const body = await readJson(event, z.object({ largeType: z.boolean() }));
	return json(await setLargeType(event.locals.actor, body.largeType));
});

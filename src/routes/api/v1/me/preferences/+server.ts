import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { api, readJson } from '#lib/server/http';
import { setLargeType, setTheme, THEMES } from '#lib/server/services/users';

/** The signed-in user's display preferences: { largeType } or { theme }. One change per call. */
export const PATCH = api(async (event) => {
	const body = await readJson(event, z.union([z.object({ largeType: z.boolean() }), z.object({ theme: z.enum(THEMES) })]));
	if ('theme' in body) return json(await setTheme(event.locals.actor, body.theme));
	return json(await setLargeType(event.locals.actor, body.largeType));
});

import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { setUsher } from '#lib/server/pass';

/** The Usher switch on a person's page. Body: { usher: boolean }. Needs admin.users. */
export const PUT = api(async ({ locals, params, request }) => json(await setUsher(locals.actor, params.id!, await request.json())));

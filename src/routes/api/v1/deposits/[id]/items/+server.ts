import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { changeItems } from '#lib/server/services/deposits';

/** Move offerings and direct gifts in or out: { add: { offerings, gifts }, remove: { offerings, gifts } }. */
export const PUT = api(async ({ locals, params, request }) => json(await changeItems(locals.actor, params.id!, await request.json())));

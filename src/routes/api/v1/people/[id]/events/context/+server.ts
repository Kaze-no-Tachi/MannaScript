import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { eventContext } from '$lib/server/services/churchbook';

/** What the Record an event dialog needs: what the user may record, and the salvation and baptism on file (spiritual.view only). */
export const GET = api(async ({ locals, params }) => json(await eventContext(locals.actor, params.id!)));

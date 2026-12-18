import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { voidContribution } from '$lib/server/services/giving';

/** Body: { reason }. Treasurer only; imported gifts only. */
export const POST = api(async ({ locals, params, request }) => json(await voidContribution(locals.actor, params.id!, await request.json())));

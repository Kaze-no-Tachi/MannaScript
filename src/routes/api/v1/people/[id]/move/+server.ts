import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { movePerson } from '$lib/server/services/people';

export const POST = api(async ({ locals, params, request }) => json(await movePerson(locals.actor, params.id!, await request.json())));

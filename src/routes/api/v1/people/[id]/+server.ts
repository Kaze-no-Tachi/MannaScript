import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { deletePerson, getPerson, updatePerson } from '$lib/server/services/people';

export const GET = api(async ({ locals, params }) => json(await getPerson(locals.actor, params.id!)));
export const PATCH = api(async ({ locals, params, request }) => json(await updatePerson(locals.actor, params.id!, await request.json())));
export const DELETE = api(async ({ locals, params }) => json(await deletePerson(locals.actor, params.id!)));

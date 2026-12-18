import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { deleteContribution, getContribution, updateContribution } from '$lib/server/services/giving';

export const GET = api(async ({ locals, params }) => json(await getContribution(locals.actor, params.id!)));
export const PATCH = api(async ({ locals, params, request }) => json(await updateContribution(locals.actor, params.id!, await request.json())));
export const DELETE = api(async ({ locals, params }) => json(await deleteContribution(locals.actor, params.id!)));

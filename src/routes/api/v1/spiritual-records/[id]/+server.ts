import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { deleteSpiritual, updateSpiritual } from '$lib/server/services/churchbook';

export const PATCH = api(async ({ locals, params, request }) => json(await updateSpiritual(locals.actor, params.id!, await request.json())));
export const DELETE = api(async ({ locals, params }) => json(await deleteSpiritual(locals.actor, params.id!)));

import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { deleteFund, updateFund } from '$lib/server/services/giving';

export const PATCH = api(async ({ locals, params, request }) => json(await updateFund(locals.actor, params.id!, await request.json())));
export const DELETE = api(async ({ locals, params }) => json(await deleteFund(locals.actor, params.id!)));

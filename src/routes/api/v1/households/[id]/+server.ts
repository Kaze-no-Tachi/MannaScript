import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { deleteHousehold, getHousehold, updateHousehold } from '#lib/server/services/households';

export const GET = api(async ({ locals, params }) => json(await getHousehold(locals.actor, params.id!)));
export const PATCH = api(async ({ locals, params, request }) => json(await updateHousehold(locals.actor, params.id!, await request.json())));
export const DELETE = api(async ({ locals, params }) => json(await deleteHousehold(locals.actor, params.id!)));

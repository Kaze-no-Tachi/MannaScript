import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { deleteUnit, getUnit, updateUnit } from '#lib/server/services/giving';

export const GET = api(async ({ locals, params, url }) =>
	json(await getUnit(locals.actor, params.id!, url.searchParams.get('year') ? Number(url.searchParams.get('year')) : undefined))
);
export const PATCH = api(async ({ locals, params, request }) => json(await updateUnit(locals.actor, params.id!, await request.json())));
export const DELETE = api(async ({ locals, params }) => json(await deleteUnit(locals.actor, params.id!)));

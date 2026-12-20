import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { deleteGroup, getGroup, updateGroup } from '#lib/server/services/groups';

export const GET = api(async ({ locals, params }) => json(await getGroup(locals.actor, params.id!)));
export const PATCH = api(async ({ locals, params, request }) => json(await updateGroup(locals.actor, params.id!, await request.json())));
export const DELETE = api(async ({ locals, params }) => json(await deleteGroup(locals.actor, params.id!)));

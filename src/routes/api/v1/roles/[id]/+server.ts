import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { deleteRole, updateRole } from '$lib/server/services/roles';

export const PATCH = api(async ({ locals, params, request }) => json(await updateRole(locals.actor, params.id!, await request.json())));
export const DELETE = api(async ({ locals, params }) => json(await deleteRole(locals.actor, params.id!)));

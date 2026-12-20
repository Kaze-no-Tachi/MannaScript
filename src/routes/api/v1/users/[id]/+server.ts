import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { deleteUser, updateUser } from '$lib/server/services/users';

export const PATCH = api(async ({ locals, params, request }) => json(await updateUser(locals.actor, params.id!, await request.json())));
export const DELETE = api(async ({ locals, params }) => json(await deleteUser(locals.actor, params.id!)));

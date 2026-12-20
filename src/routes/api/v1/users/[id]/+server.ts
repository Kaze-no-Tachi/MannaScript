import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { deleteUser, updateUser } from '$lib/server/services/users';

export const PATCH = api(async ({ locals, params, request }) => json(await updateUser(locals.actor, params.id!, await request.json())));
/** Body (optional): { followUpsTo: userId | null } when the user has open follow-ups. */
export const DELETE = api(async ({ locals, params, request }) => {
	const text = await request.text();
	return json(await deleteUser(locals.actor, params.id!, text ? JSON.parse(text) : {}));
});

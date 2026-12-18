import { json } from '@sveltejs/kit';
import { api, readJson } from '$lib/server/http';
import { deleteRole, roleUpdateSchema, updateRole } from '$lib/server/services/roles';

export const PATCH = api(async (event) => {
	const body = await readJson(event, roleUpdateSchema);
	return json(await updateRole(event.locals.actor, event.params.id!, body));
});
export const DELETE = api(async ({ locals, params }) => json(await deleteRole(locals.actor, params.id!)));

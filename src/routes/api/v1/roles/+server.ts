import { json } from '@sveltejs/kit';
import { api, readJson } from '$lib/server/http';
import { createCustomRole, listRoles, roleCreateSchema } from '$lib/server/services/roles';

export const GET = api(async ({ locals }) => json(await listRoles(locals.actor)));
export const POST = api(async (event) => {
	const body = await readJson(event, roleCreateSchema);
	return json(await createCustomRole(event.locals.actor, body), { status: 201 });
});

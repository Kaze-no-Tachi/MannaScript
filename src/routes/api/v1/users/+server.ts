import { json } from '@sveltejs/kit';
import { api, readJson } from '$lib/server/http';
import { createUser, listUsers, userCreateSchema } from '$lib/server/services/users';

export const GET = api(async ({ locals }) => json(await listUsers(locals.actor)));
export const POST = api(async (event) => {
	const body = await readJson(event, userCreateSchema);
	return json(await createUser(event.locals.actor, body), { status: 201 });
});

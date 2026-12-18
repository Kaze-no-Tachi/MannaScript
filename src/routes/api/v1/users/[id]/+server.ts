import { json } from '@sveltejs/kit';
import { api, readJson } from '$lib/server/http';
import { updateUser, userUpdateSchema } from '$lib/server/services/users';

export const PATCH = api(async (event) => {
	const body = await readJson(event, userUpdateSchema);
	return json(await updateUser(event.locals.actor, event.params.id!, body));
});

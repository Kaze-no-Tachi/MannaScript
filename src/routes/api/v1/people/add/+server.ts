import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { requireAny } from '$lib/server/actor';
import { addPerson } from '$lib/server/services/addPerson';

/**
 * Adds a person with their household, how they are joining, and an optional photo, in one save.
 * JSON body, or multipart with `data` (JSON) and `photo` (file).
 */
export const POST = api(async ({ locals, request }) => {
	requireAny(locals.actor, 'people.edit');
	if ((request.headers.get('content-type') ?? '').includes('multipart/form-data')) {
		const form = await request.formData();
		let data: unknown = {};
		try {
			data = JSON.parse(String(form.get('data') ?? '{}'));
		} catch {
			data = {};
		}
		const photo = form.get('photo');
		return json(await addPerson(locals.actor, data, photo instanceof File && photo.size > 0 ? photo : null), { status: 201 });
	}
	return json(await addPerson(locals.actor, await request.json()), { status: 201 });
});

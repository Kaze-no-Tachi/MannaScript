import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { requireAny } from '#lib/server/actor';
import { setHouseholdPhoto } from '#lib/server/services/photos';

export const POST = api(async ({ locals, params, request }) => {
	requireAny(locals.actor, 'people.edit');
	const form = await request.formData().catch(() => new FormData());
	const file = form.get('photo');
	if (!(file instanceof File)) return json({ error: 'Choose a photo to upload.' }, { status: 400 });
	return json(await setHouseholdPhoto(locals.actor, params.id!, file), { status: 201 });
});
export const DELETE = api(async ({ locals, params }) => json(await setHouseholdPhoto(locals.actor, params.id!, null)));

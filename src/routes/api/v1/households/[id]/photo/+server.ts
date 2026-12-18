import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { setHouseholdPhoto } from '$lib/server/services/photos';

export const POST = api(async ({ locals, params, request }) => {
	const form = await request.formData();
	return json(await setHouseholdPhoto(locals.actor, params.id!, form.get('photo') as File | null ?? null), { status: 201 });
});
export const DELETE = api(async ({ locals, params }) => json(await setHouseholdPhoto(locals.actor, params.id!, null)));

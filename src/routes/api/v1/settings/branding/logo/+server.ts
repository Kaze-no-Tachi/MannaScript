import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { removeLogo, uploadLogo } from '$lib/server/services/branding';

/** Upload the church logo (multipart field "file"): PNG, JPG or a safe SVG, up to 2 MB. */
export const POST = api(async ({ locals, request }) => {
	const form = await request.formData().catch(() => null);
	const file = form?.get('file');
	return json(await uploadLogo(locals.actor, file instanceof File ? file : null));
});
export const DELETE = api(async ({ locals }) => json(await removeLogo(locals.actor)));

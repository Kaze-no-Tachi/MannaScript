import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { removeSignature, uploadSignature } from '#lib/server/services/letters';

/** A PNG of the signature (multipart field "file"), up to 1 MB. Shown only on letters. */
export const POST = api(async ({ locals, params, request }) => {
	const form = await request.formData().catch(() => null);
	const file = form?.get('file');
	return json(await uploadSignature(locals.actor, params.id!, file instanceof File ? file : null));
});
export const DELETE = api(async ({ locals, params }) => json(await removeSignature(locals.actor, params.id!)));

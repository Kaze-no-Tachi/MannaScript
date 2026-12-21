import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { listDocuments, uploadDocument } from '#lib/server/services/documents';

/** The documents the signed-in user may open here, newest first. */
export const GET = api(async ({ locals, params }) => json(await listDocuments(locals.actor, { householdId: params.id! })));

/** Adds one file (multipart: file, title, category, visibility). Several files are several requests. */
export const POST = api(async ({ locals, params, request }) => {
	const form = await request.formData().catch(() => new FormData());
	const file = form.get('file');
	const text = (k: string) => (typeof form.get(k) === 'string' ? String(form.get(k)) : undefined);
	const doc = await uploadDocument(locals.actor, { householdId: params.id! }, { file: file instanceof File ? file : null, title: text('title'), category: text('category'), visibility: text('visibility') });
	return json(doc, { status: 201 });
});

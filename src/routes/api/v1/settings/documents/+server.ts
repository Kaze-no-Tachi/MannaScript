import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { requireAny } from '#lib/server/actor';
import { documentSettings, updateDocumentSettings } from '#lib/server/services/documents';

/** The document categories (Settings, Custom fields). */
export const GET = api(async ({ locals }) => {
	requireAny(locals.actor, 'admin.settings');
	return json(await documentSettings());
});
export const PUT = api(async ({ locals, request }) => json(await updateDocumentSettings(locals.actor, await request.json().catch(() => ({})))));

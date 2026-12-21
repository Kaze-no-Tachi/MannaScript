import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { requireAny } from '#lib/server/actor';
import { letterSettings, updateLetterSettings } from '#lib/server/services/letters';

export const GET = api(async ({ locals }) => {
	requireAny(locals.actor, 'letters.manage', 'admin.settings');
	return json(await letterSettings());
});
export const PUT = api(async ({ locals, request }) => json(await updateLetterSettings(locals.actor, await request.json().catch(() => ({})))));

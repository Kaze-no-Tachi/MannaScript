import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { updateEmailTemplate } from '#lib/server/email/prefs';

/** Turn an optional email on or off, or edit its subject and opening (admin.settings, audited). */
export const PATCH = api(async ({ locals, params, request }) => json(await updateEmailTemplate(locals.actor, params.key!, await request.json())));

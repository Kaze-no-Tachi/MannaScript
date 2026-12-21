import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { emailCatalog } from '#lib/server/email/prefs';

/** Every email MannaScript sends, with its switch, subject and opening (admin.settings). */
export const GET = api(async ({ locals }) => json(await emailCatalog(locals.actor)));

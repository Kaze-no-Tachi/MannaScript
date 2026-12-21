import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { emailLetter } from '#lib/server/services/letters';

/** Emails one letter, with the PDF attached, when its template allows email. */
export const POST = api(async ({ locals, request }) => json(await emailLetter(locals.actor, await request.json().catch(() => ({})))));

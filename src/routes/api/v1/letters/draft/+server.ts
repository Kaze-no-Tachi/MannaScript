import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { draftLetter } from '#lib/server/services/letters';

/** A template's wording with one person's fields filled in, for the Write a letter box. */
export const POST = api(async ({ locals, request }) => json(await draftLetter(locals.actor, await request.json().catch(() => ({})))));

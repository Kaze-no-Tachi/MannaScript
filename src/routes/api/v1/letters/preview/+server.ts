import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { previewLetter } from '#lib/server/services/letters';

/** The letter as it will print, as page pictures: { pages, images, hidden }. */
export const POST = api(async ({ locals, request }) => json(await previewLetter(locals.actor, await request.json().catch(() => ({})))));

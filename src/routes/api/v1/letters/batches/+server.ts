import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { createBatch } from '#lib/server/services/letters';

/** Starts letters to one person, a household or a list. The PDF is at pdfUrl; labels at labelsUrl. */
export const POST = api(async ({ locals, request }) => json(await createBatch(locals.actor, await request.json().catch(() => ({}))), { status: 201 }));

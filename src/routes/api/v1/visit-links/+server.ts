import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { createVisitLink, listVisitLinks } from '$lib/server/services/visitLinks';

export const GET = api(async ({ locals }) => json(await listVisitLinks(locals.actor)));
/** Body: { workerPersonId, personIds, expiresAt? }. Returns the link (shown once) and its QR code. */
export const POST = api(async ({ locals, request }) => json(await createVisitLink(locals.actor, await request.json()), { status: 201 }));

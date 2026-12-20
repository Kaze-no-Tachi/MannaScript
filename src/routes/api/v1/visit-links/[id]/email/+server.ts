import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { emailVisitLink } from '#lib/server/services/visitLinks';

/** Body: { url } (the link just made). Emails it to the worker when email is set up. */
export const POST = api(async ({ locals, params, request }) => json(await emailVisitLink(locals.actor, { ...(await request.json()), id: params.id })));

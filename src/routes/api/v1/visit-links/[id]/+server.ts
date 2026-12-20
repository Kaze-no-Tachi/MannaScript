import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { revokeVisitLink } from '$lib/server/services/visitLinks';

/** Revoke: the link stops working at once. */
export const DELETE = api(async ({ locals, params }) => json(await revokeVisitLink(locals.actor, params.id!)));

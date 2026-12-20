import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { bulkTag } from '#lib/server/services/tags';

/** Add or remove one tag on many people or households: { action, name, personIds, householdIds }. */
export const POST = api(async ({ locals, request }) => json(await bulkTag(locals.actor, await request.json())));

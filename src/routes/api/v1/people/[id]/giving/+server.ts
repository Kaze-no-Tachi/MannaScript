import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { givingForPerson } from '$lib/server/services/givingPanel';

/** The Giving panel on a member page (giving.view only). */
export const GET = api(async ({ locals, params }) => json(await givingForPerson(locals.actor, params.id!)));

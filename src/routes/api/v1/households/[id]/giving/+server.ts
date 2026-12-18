import { json } from '@sveltejs/kit';
import { api } from '$lib/server/http';
import { givingForHousehold } from '$lib/server/services/givingPanel';

/** The Giving panel on a household page (giving.view only). */
export const GET = api(async ({ locals, params }) => json(await givingForHousehold(locals.actor, params.id!)));
